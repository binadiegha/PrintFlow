# Run by Setup (elevated) after copying files. Gives the installed PrintFlow service a
# trusted HTTPS certificate for https://localhost (Office only loads add-ins over HTTPS)
# and writes its settings. Windows PowerShell 5.1 compatible.
#
#   - The certificate's private key lives only in {app}\localhost.pfx, which the service loads.
#   - Its public part is added to Trusted Root (Local Machine) so Excel trusts https://localhost.
#   - It is a leaf certificate (not a CA) valid only for "localhost", so trusting it can't vouch for anything else.

param(
    [Parameter(Mandatory)] [string]$AppDir,
    [int]$Port = 5281,
    [string]$AddinId = "2bd8ba71-e941-4ae0-97fa-1d031ddec065",
    # For testing the script without changing the machine's trusted certificates.
    [switch]$SkipTrust
)

$ErrorActionPreference = "Stop"
$pfxPath = Join-Path $AppDir "localhost.pfx"
$settingsPath = Join-Path $AppDir "appsettings.Production.json"
$subject = "CN=localhost, O=PrintFlow"

function Log($msg) { Add-Content -Path (Join-Path $AppDir "install.log") -Value "$(Get-Date -Format s)  $msg" }

function Get-ExistingCert {
    if (-not ((Test-Path $pfxPath) -and (Test-Path $settingsPath))) { return $null }
    try {
        $settings = Get-Content $settingsPath -Raw | ConvertFrom-Json
        $password = $settings.Kestrel.Endpoints.Https.Certificate.Password
        $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($pfxPath, $password)
        # Reuse it on upgrades unless it's about to expire.
        if ($cert.NotAfter -gt (Get-Date).AddDays(60)) { return @{ Cert = $cert; Password = $password } }
    } catch { Log "Existing certificate unusable: $_" }
    return $null
}

function New-LocalhostCert {
    $rsa = [System.Security.Cryptography.RSA]::Create(2048)
    $req = New-Object System.Security.Cryptography.X509Certificates.CertificateRequest(
        $subject, $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256,
        [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $san = New-Object System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder
    $san.AddDnsName("localhost")
    $san.AddIpAddress([System.Net.IPAddress]::Loopback)
    $san.AddIpAddress([System.Net.IPAddress]::IPv6Loopback)
    $req.CertificateExtensions.Add($san.Build())
    $req.CertificateExtensions.Add((New-Object System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension($false, $false, 0, $true)))
    $req.CertificateExtensions.Add((New-Object System.Security.Cryptography.X509Certificates.X509KeyUsageExtension(
        ([System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor
         [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment), $true)))
    $eku = New-Object System.Security.Cryptography.OidCollection
    [void]$eku.Add((New-Object System.Security.Cryptography.Oid("1.3.6.1.5.5.7.3.1"))) # server authentication
    $req.CertificateExtensions.Add((New-Object System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension($eku, $false)))

    $cert = $req.CreateSelfSigned([DateTimeOffset]::Now.AddDays(-1), [DateTimeOffset]::Now.AddYears(5))
    $bytes = New-Object byte[] 24
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $password = [Convert]::ToBase64String($bytes)
    [System.IO.File]::WriteAllBytes($pfxPath, $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $password))
    return @{ Cert = $cert; Password = $password }
}

function Set-TrustedRoot($cert) {
    $store = New-Object System.Security.Cryptography.X509Certificates.X509Store("Root", "LocalMachine")
    $store.Open("ReadWrite")
    try {
        # Drop PrintFlow certificates from earlier installs, then trust this one (public part only).
        foreach ($old in @($store.Certificates | Where-Object { $_.Subject -eq $subject -and $_.Thumbprint -ne $cert.Thumbprint })) {
            $store.Remove($old)
        }
        if (-not ($store.Certificates | Where-Object Thumbprint -eq $cert.Thumbprint)) {
            $public = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2(,$cert.Export("Cert"))
            $public.FriendlyName = "PrintFlow (localhost)"
            $store.Add($public)
        }
    } finally { $store.Close() }
}

try {
    Log "Installing to $AppDir"
    $made = Get-ExistingCert
    if (-not $made) { $made = New-LocalhostCert; Log "Created certificate $($made.Cert.Thumbprint)" }
    if (-not $SkipTrust) { Set-TrustedRoot $made.Cert }

    $settings = [ordered]@{
        Kestrel   = @{ Endpoints = @{ Https = @{
            Url         = "https://localhost:$Port"
            Certificate = @{ Path = $pfxPath; Password = $made.Password }
        } } }
        PrintFlow = @{
            AddinId       = $AddinId
            AddinManifest = (Join-Path $AppDir "manifest.xml")
        }
        Logging   = @{ LogLevel = @{ Default = "Warning" } }
    }
    $settings | ConvertTo-Json -Depth 8 | Set-Content -Path $settingsPath -Encoding UTF8
    Log "Wrote $settingsPath"
} catch {
    Log "FAILED: $_"
    throw
}
