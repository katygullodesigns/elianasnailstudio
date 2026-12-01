/* =========================================================
   ELIANA'S NAIL STUDIO
   WEBSITE JAVASCRIPT

   Appointment booking is handled externally through Koalendar.
========================================================= */

(() => {
  "use strict";

  /* =========================================================
     1. MOBILE NAVIGATION
  ========================================================= */

  window.toggleMenu = function () {
    const nav = document.querySelector("nav");

    const menuButton =
      document.querySelector(".mobile-menu-btn");

    if (!nav) return;

    const isOpen =
      nav.classList.toggle("mobile-open");

    document.body.classList.toggle(
      "menu-open",
      isOpen
    );

    if (menuButton) {
      menuButton.textContent =
        isOpen ? "✕" : "☰";

      menuButton.setAttribute(
        "aria-expanded",
        String(isOpen)
      );
    }
  };


  /* =========================================================
     2. MOBILE NAVIGATION LINKS
  ========================================================= */

  function bindMobileNavigation() {
    const nav = document.querySelector("nav");

    const menuButton =
      document.querySelector(".mobile-menu-btn");

    if (menuButton) {
      menuButton.setAttribute(
        "aria-expanded",
        "false"
      );
    }

    document.querySelectorAll("nav a")
      .forEach(link => {
        link.addEventListener("click", () => {
          nav?.classList.remove("mobile-open");

          document.body.classList.remove(
            "menu-open"
          );

          if (menuButton) {
            menuButton.textContent = "☰";

            menuButton.setAttribute(
              "aria-expanded",
              "false"
            );
          }
        });
      });
  }


  /* =========================================================
     3. INITIALIZE WEBSITE
  ========================================================= */

  function initializeWebsite() {
    bindMobileNavigation();

    console.info(
      "Eliana's Nail Studio website initialized."
    );
  }


  /* =========================================================
     4. PAGE READY
  ========================================================= */

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      initializeWebsite,
      { once: true }
    );
  } else {
    initializeWebsite();
  }

})();
