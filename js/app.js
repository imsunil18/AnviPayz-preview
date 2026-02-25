/* js/app.js */

document.addEventListener("DOMContentLoaded", () => {
    const html = document.documentElement;
    const body = document.body;
    const themeButtons = document.querySelectorAll("#theme-toggle, .mobile-theme-toggle");
    const menuBtn = document.getElementById("menu-btn");
    const sidebar = document.querySelector(".sidebar");
    const overlay = document.querySelector(".overlay");
    const sidebarBrand = document.querySelector(".app-container > .sidebar .brand");
    const NAV_COLLAPSE_KEY = "anvi-nav-collapsed";
    const DESKTOP_BREAKPOINT = 768;
    let desktopNavToggleBtn = null;

    // Safety reset: prevent stale drawer state from blocking page scroll
    sidebar?.classList.remove("open");
    overlay?.classList.remove("active");
    body.classList.remove("drawer-open");

    const isDesktopViewport = () => window.innerWidth > DESKTOP_BREAKPOINT;

    function getMenuIcon() {
        return menuBtn?.querySelector("i");
    }

    function syncMenuButtonIcon() {
        const icon = getMenuIcon();
        if (!icon) return;

        const isOpen = sidebar?.classList.contains("open");
        icon.classList.toggle("ri-menu-line", !isOpen);
        icon.classList.toggle("ri-close-line", isOpen);
        menuBtn?.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
    }

    function updateDesktopToggleButton() {
        if (!desktopNavToggleBtn) return;
        const collapsed = body.classList.contains("nav-collapsed");
        const icon = desktopNavToggleBtn.querySelector("i");
        const label = desktopNavToggleBtn.querySelector("span");

        desktopNavToggleBtn.classList.toggle("is-collapsed", collapsed);
        if (icon) {
            icon.className = collapsed ? "ri-arrow-right-s-line" : "ri-arrow-left-s-line";
        }
        if (label) {
            label.textContent = collapsed ? "Show Nav" : "Hide Nav";
        }
        desktopNavToggleBtn.setAttribute("aria-label", collapsed ? "Show sidebar navigation" : "Hide sidebar navigation");
        desktopNavToggleBtn.setAttribute("title", collapsed ? "Show navigation" : "Hide navigation");
    }

    function applyDesktopNavState() {
        const shouldCollapse = localStorage.getItem(NAV_COLLAPSE_KEY) === "1";
        html.classList.toggle("nav-collapsed-pref", shouldCollapse);
        const useCollapsed = shouldCollapse && isDesktopViewport();
        body.classList.toggle("nav-collapsed", useCollapsed);
        updateDesktopToggleButton();
    }

    function setDesktopNavCollapsed(nextState) {
        localStorage.setItem(NAV_COLLAPSE_KEY, nextState ? "1" : "0");
        html.classList.toggle("nav-collapsed-pref", nextState);
        applyDesktopNavState();
    }

    function ensureDesktopNavToggleButton() {
        if (!sidebarBrand || desktopNavToggleBtn) return;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "desktop-nav-toggle-btn";
        btn.innerHTML = '<i class="ri-arrow-left-s-line"></i><span class="sr-only">Toggle Nav</span>';
        btn.addEventListener("click", () => {
            const isCollapsed = localStorage.getItem(NAV_COLLAPSE_KEY) === "1";
            setDesktopNavCollapsed(!isCollapsed);
        });

        sidebarBrand.appendChild(btn);
        desktopNavToggleBtn = btn;
        updateDesktopToggleButton();
    }

    function ensureMobileSidebarCloseButton() {
        if (!sidebar || sidebar.querySelector(".sidebar-close-btn")) return;

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "sidebar-close-btn";
        closeBtn.setAttribute("aria-label", "Close sidebar");
        closeBtn.innerHTML = '<i class="ri-close-line"></i>';
        closeBtn.addEventListener("click", () => {
            closeDrawer();
        });

        sidebar.appendChild(closeBtn);
    }

    function updateThemeIcons(theme) {
        themeButtons.forEach((button) => {
            const icon = button.querySelector("i");
            if (!icon) return;
            if (theme === "dark") {
                icon.classList.remove("ri-moon-line");
                icon.classList.add("ri-sun-line");
            } else {
                icon.classList.remove("ri-sun-line");
                icon.classList.add("ri-moon-line");
            }
        });
    }

    const savedTheme = localStorage.getItem("anvi-theme") || "light";
    html.setAttribute("data-theme", savedTheme);
    updateThemeIcons(savedTheme);

    themeButtons.forEach((button) => {
        button.addEventListener("click", () => {
            const currentTheme = html.getAttribute("data-theme");
            const nextTheme = currentTheme === "light" ? "dark" : "light";
            html.setAttribute("data-theme", nextTheme);
            localStorage.setItem("anvi-theme", nextTheme);
            updateThemeIcons(nextTheme);
        });
    });

    function openDrawer() {
        if (!sidebar || !overlay) return;
        sidebar.classList.add("open");
        overlay.classList.add("active");
        body.classList.add("drawer-open");
        syncMenuButtonIcon();
    }

    function closeDrawer() {
        if (!sidebar || !overlay) return;
        sidebar.classList.remove("open");
        overlay.classList.remove("active");
        body.classList.remove("drawer-open");
        syncMenuButtonIcon();
    }

    menuBtn?.addEventListener("click", () => {
        const isOpen = sidebar?.classList.contains("open");
        if (isOpen) {
            closeDrawer();
            return;
        }
        openDrawer();
    });

    overlay?.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeDrawer();
        }
    });

    window.addEventListener("resize", () => {
        if (isDesktopViewport()) {
            closeDrawer();
        }
        applyDesktopNavState();
        syncMenuButtonIcon();
    });
    window.addEventListener("pageshow", closeDrawer);

    const routeFallback = {
        "": "home.html",
        "index.html": "home.html",
        "spin.html": "tasks.html"
    };
    const currentPage = (window.location.pathname.split("/").pop() || "").toLowerCase();
    const targetPage = routeFallback[currentPage] || currentPage;

    const links = document.querySelectorAll(".nav-item, .mobile-nav-item");
    let activeMatched = false;
    links.forEach((link) => {
        link.classList.remove("active");
        const href = (link.getAttribute("href") || "").split("?")[0].trim().toLowerCase();
        if (!href || href.startsWith("javascript:")) return;
        if (href === targetPage) {
            link.classList.add("active");
            activeMatched = true;
        }
    });

    if (!activeMatched) {
        links.forEach((link) => {
            const href = (link.getAttribute("href") || "").toLowerCase();
            if (href === "home.html") {
                link.classList.add("active");
            }
        });
    }

    const mobileLabelMap = {
        "home.html": "Home",
        "tasks.html": "Tasks",
        "wallet.html": "Wallet",
        "refer.html": "Refer",
        "recharge.html": "Recharge",
        "notifications.html": "Alerts",
        "support.html": "Help"
    };

    document.querySelectorAll(".mobile-nav-item").forEach((item) => {
        const href = (item.getAttribute("href") || "").split("?")[0].trim().toLowerCase();
        const fallbackLabel = mobileLabelMap[href] || "Menu";
        let label = item.querySelector("span");
        if (!label) {
            label = document.createElement("span");
            item.appendChild(label);
        }
        if (!label.textContent || !label.textContent.trim()) {
            label.textContent = fallbackLabel;
        }
    });

    document.querySelectorAll(".sidebar .nav-item").forEach((link) => {
        const navLabel = link.textContent.replace(/\s+/g, " ").trim();
        if (navLabel) {
            link.setAttribute("data-nav-label", navLabel);
        }
        link.addEventListener("click", closeDrawer);
    });

    document
        .querySelectorAll('.nav-footer a[href="index.html"], .nav-footer a[href="index"]')
        .forEach((link) => {
            const logoutUrl = new URL("index.html", window.location.href);
            logoutUrl.searchParams.set("logout", "1");
            link.setAttribute("href", `${logoutUrl.pathname}${logoutUrl.search}`);
        });

    ensureDesktopNavToggleButton();
    ensureMobileSidebarCloseButton();
    applyDesktopNavState();
    syncMenuButtonIcon();

    // Refer page copy/share behavior is handled in js/refer.js
});
