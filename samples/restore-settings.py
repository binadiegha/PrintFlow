"""Points PrintFlow back at your real templates and printed-labels folders after the demo screenshots."""
import json, ssl, urllib.request

ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
settings = {
    "templatesFolder": r"C:\Users\jones\OneDrive\Documents\PrintFlow\Templates",
    "printedLabelsFolder": r"C:\Users\jones\OneDrive\Documents\PrintFlow\Printed Labels",
    "defaultPrinter": "",
    "defaultDpi": 203,
    "dateFormat": "uk",
}
req = urllib.request.Request("https://localhost:5281/api/settings", method="PUT", data=json.dumps(settings).encode(),
                             headers={"Content-Type": "application/json"})
print(urllib.request.urlopen(req, context=ctx).read().decode())
