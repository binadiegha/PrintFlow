// PrintFlow website: download links, theme toggle, mobile menu, screenshots, docs contents.

// ---- Edit these when you publish ----------------------------------------------------------
const SITE = {
  /** The GitHub repository the app lives in. */
  repo: "https://github.com/YOUR-GITHUB-NAME/printflow",
  /** Current release, shown next to the download buttons. */
  version: "1.0.1",
  /** Installer size, shown next to the download buttons. */
  size: "58 MB",
};
// -------------------------------------------------------------------------------------------

(function () {
  const root = document.documentElement;

  // Links: data-link="releases" → the repo's latest release, "repo" → the repo, "issues" → its issues.
  const links = {
    repo: SITE.repo,
    releases: `${SITE.repo}/releases/latest`,
    issues: `${SITE.repo}/issues`,
    license: `${SITE.repo}/blob/main/LICENSE`,
  };
  document.querySelectorAll("[data-link]").forEach((a) => {
    const href = links[a.dataset.link];
    if (href) a.href = href;
  });
  document.querySelectorAll("[data-version]").forEach((el) => { el.textContent = SITE.version; });
  document.querySelectorAll("[data-size]").forEach((el) => { el.textContent = SITE.size; });
  document.querySelectorAll("[data-year]").forEach((el) => { el.textContent = String(new Date().getFullYear()); });

  // Theme: follows the system until the visitor picks one.
  const read = () => { try { return localStorage.getItem("pf-theme"); } catch { return null; } };
  const saved = read();
  if (saved === "light" || saved === "dark") root.dataset.theme = saved;
  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dark = root.dataset.theme
        ? root.dataset.theme === "dark"
        : matchMedia("(prefers-color-scheme: dark)").matches;
      root.dataset.theme = dark ? "light" : "dark";
      try { localStorage.setItem("pf-theme", root.dataset.theme); } catch { /* not remembered */ }
    });
  });

  // Header turns to glass once the page scrolls.
  const header = document.querySelector(".site-header");
  const hero = document.querySelector(".hero");
  const onScroll = () => {
    header?.classList.toggle("scrolled", scrollY > 8);
    // Light glass while the header is over the (always light) hero.
    header?.classList.toggle("on-hero", !!hero && hero.getBoundingClientRect().bottom > 80);
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // Mobile menu
  const toggle = document.querySelector(".menu-toggle");
  const nav = document.querySelector(".nav");
  if (toggle && nav) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => nav.classList.remove("open")));
  }

  // Screenshots: the Excel sketch shows until the real image loads.
  document.querySelectorAll(".shot-img img").forEach((img) => {
    const box = img.closest(".shot-img");
    const done = () => { if (img.naturalWidth > 0) box.classList.add("loaded"); };
    if (img.complete) done(); else img.addEventListener("load", done);
    img.addEventListener("error", () => { img.style.visibility = "hidden"; });
  });

  // Docs: the contents start collapsed on narrow screens, and close after picking a section there.
  const toc = document.querySelector(".toc details");
  if (toc && matchMedia("(max-width: 959px)").matches) {
    toc.open = false;
    toc.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => { toc.open = false; }));
  }

  // Docs: highlight the section being read in the contents.
  const tocLinks = [...document.querySelectorAll(".toc a[href^='#']")];
  if (tocLinks.length && "IntersectionObserver" in window) {
    const byId = new Map(tocLinks.map((a) => [a.getAttribute("href").slice(1), a]));
    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        tocLinks.forEach((a) => a.classList.remove("active"));
        byId.get(e.target.id)?.classList.add("active");
      }
    }, { rootMargin: "-90px 0px -70% 0px" });
    byId.forEach((_, id) => { const el = document.getElementById(id); if (el) observer.observe(el); });
  }
})();
