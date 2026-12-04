(() => {
  const body = document.body;
  const landingGrid = document.querySelector(".landing-hero-grid");
  const logoStage = document.querySelector(".landing-logo-stage");
  const loginPanel = document.getElementById("publicLoginPanel");
  const registerPanel = document.getElementById("publicRegisterPanel");
  const visualWrap = document.querySelector(".landing-visual-wrap");
  const landingCtaRow = document.querySelector(".landing-cta-row");
  const mobileAuthSlot = document.getElementById("mobileAuthSlot");
  const mobileLayout = window.matchMedia("(max-width: 900px)");
  const mobileMenu = document.getElementById("mobileMenu");
  const mobileMenuToggle = document.getElementById("mobileMenuToggle");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const transitionDuration = reducedMotion.matches ? 0 : 420;
  const fadeDuration = transitionDuration / 2;
  let transitionTimer;

  const setPath = (view, push) => {
    const targetPath = view === "login" ? "/login" : view === "register" ? "/register" : "/";
    if (window.location.pathname === targetPath && !window.location.search) return;
    if (push) window.history.pushState({ publicAuthView: view }, "", targetPath);
    else window.history.replaceState({ publicAuthView: view }, "", targetPath);
  };

  const closeMobileMenu = () => {
    mobileMenu?.classList.remove("active");
    mobileMenuToggle?.classList.remove("active");
    mobileMenuToggle?.setAttribute("aria-expanded", "false");
    mobileMenuToggle?.setAttribute("aria-label", "Open menu");
  };

  const surfaceForView = (view) => (
    view === "login" ? loginPanel : view === "register" ? registerPanel : logoStage
  );

  const updateLandingCtaAccess = (view) => {
    const hidden = view !== "landing";
    if (landingCtaRow) {
      landingCtaRow.inert = hidden;
      landingCtaRow.setAttribute("aria-hidden", String(hidden));
    }
  };

  const placeAuthPanels = () => {
    const destination = mobileLayout.matches ? mobileAuthSlot : visualWrap;
    if (!destination) return;
    [loginPanel, registerPanel].filter(Boolean).forEach((panel) => {
      if (panel.parentElement !== destination) destination.append(panel);
    });
  };

  const finishView = (view) => {
    const activeSurface = surfaceForView(view);
    [logoStage, loginPanel, registerPanel].filter(Boolean).forEach((surface) => {
      surface.hidden = surface !== activeSurface;
      surface.inert = surface !== activeSurface;
      surface.classList.remove("public-auth-fade-in", "public-auth-fade-out");
    });
    delete body.dataset.transitioning;
  };

  const setAuthView = (view, { push = false, animate = true } = {}) => {
    if (!landingGrid || !logoStage || !loginPanel || !["landing", "login", "register"].includes(view)) return;
    if (view === "register" && !registerPanel) return;
    if (body.dataset.publicAuthView === view && !body.dataset.transitioning) return;
    window.clearTimeout(transitionTimer);
    if (body.dataset.transitioning) finishView(body.dataset.publicAuthView);
    closeMobileMenu();
    const previousView = body.dataset.publicAuthView;
    const source = surfaceForView(previousView);
    const target = surfaceForView(view);
    const duration = animate && !reducedMotion.matches ? transitionDuration : 0;
    setPath(view, push);

    let transitionStarted = false;
    if (duration && source && target && source !== target) {
      source.hidden = false;
      source.inert = true;
      target.inert = true;
      source.classList.add("public-auth-fade-out");
      body.dataset.transitioning = "true";
      transitionStarted = true;
    }

    body.dataset.publicAuthView = view;
    updateLandingCtaAccess(view);
    document.title = view === "login"
      ? "Login | ComLab"
      : view === "register"
        ? "Register | ComLab"
        : "ComLab | Computer Laboratory Facilities Management System";

    if (!transitionStarted) finishView(view);
    else {
      transitionTimer = window.setTimeout(() => {
        source.hidden = true;
        source.classList.remove("public-auth-fade-out");
        target.hidden = false;
        target.classList.add("public-auth-fade-in");
        transitionTimer = window.setTimeout(() => finishView(view), fadeDuration);
      }, fadeDuration);
    }
    if (target !== logoStage && (!transitionStarted || duration === 0)) {
      target?.querySelector("input:not([type='hidden']):not([type='checkbox'])")?.focus({ preventScroll: true });
    } else if (target !== logoStage) {
      window.setTimeout(() => {
        if (body.dataset.publicAuthView === view) {
          target?.querySelector("input:not([type='hidden']):not([type='checkbox'])")?.focus({ preventScroll: true });
        }
      }, duration);
    }
  };

  const initialView = ["login", "register"].includes(body.dataset.publicAuthView)
    ? body.dataset.publicAuthView
    : "landing";
  if (landingGrid && logoStage && loginPanel) {
    placeAuthPanels();
    mobileLayout.addEventListener("change", placeAuthPanels);
    updateLandingCtaAccess(initialView);
    finishView(initialView);
    document.title = initialView === "login"
      ? "Login | ComLab"
      : initialView === "register"
        ? "Register | ComLab"
        : "ComLab | Computer Laboratory Facilities Management System";

    document.querySelectorAll("[data-public-login-link]").forEach((link) => {
      link.addEventListener("click", (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setAuthView("login", { push: true });
      });
    });

    document.querySelectorAll("[data-public-register-link]").forEach((link) => {
      link.addEventListener("click", (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setAuthView("register", { push: true });
      });
    });

    document.querySelectorAll("[data-public-back-home]").forEach((button) => {
      button.addEventListener("click", () => {
        setAuthView("landing", { push: true });
      });
    });

    document.addEventListener("click", (event) => {
      const homeLink = event.target instanceof Element
        ? event.target.closest('a[href="/"], a[href^="/#"]')
        : null;
      if (!homeLink || !["login", "register"].includes(body.dataset.publicAuthView)) return;
      event.preventDefault();
      const hash = new URL(homeLink.href, window.location.origin).hash;
      setAuthView("landing", { push: true });
      if (hash) window.setTimeout(() => window.location.assign(`/${hash}`), transitionDuration);
    });

    window.addEventListener("popstate", () => {
      const view = window.location.pathname === "/login"
        ? "login"
        : window.location.pathname === "/register"
          ? "register"
          : "landing";
      setAuthView(view, { animate: true });
    });
  }

  const scanPcStationButton = document.getElementById("scanPcStationButton");
  scanPcStationButton?.addEventListener("click", () => {
    if (typeof window.openComLabQRScanner !== "function") {
      console.error("The PC station QR scanner is not available.");
      return;
    }
    window.openComLabQRScanner({ flow: "pc-station" });
  });

  const form = document.querySelector(".public-login-form");
  const email = document.getElementById("publicLoginEmail");
  const emailMessage = document.getElementById("publicLoginEmailMessage");
  const password = document.getElementById("publicLoginPassword");
  const capsWarning = document.getElementById("publicLoginCapsLock");
  const submitButton = form?.querySelector(".public-login-submit");
  const submitLabel = form?.querySelector(".public-submit-label");
  const submitSpinner = form?.querySelector(".public-submit-spinner");

  const updateEmailMessage = () => {
    if (!email || !emailMessage) return;
    let message = "";
    if (email.value.trim() && email.validity.typeMismatch) message = "Enter a valid email address.";
    emailMessage.textContent = message;
    emailMessage.hidden = !message;
    if (message) email.setAttribute("aria-invalid", "true");
    else email.removeAttribute("aria-invalid");
  };

  email?.addEventListener("blur", () => {
    email.dataset.touched = "true";
    updateEmailMessage();
  });
  email?.addEventListener("input", updateEmailMessage);
  form?.addEventListener("submit", () => {
    updateEmailMessage();
    if (!form.checkValidity()) return;
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.setAttribute("aria-busy", "true");
    }
    if (submitLabel) submitLabel.textContent = "Signing in…";
    if (submitSpinner) submitSpinner.hidden = false;
  });

  const passwordToggle = document.querySelector(".public-password-toggle");
  passwordToggle?.addEventListener("click", () => {
    if (!password) return;
    const isVisible = password.type === "text";
    password.type = isVisible ? "password" : "text";
    passwordToggle.setAttribute("aria-label", isVisible ? "Show password" : "Hide password");
    passwordToggle.setAttribute("aria-pressed", String(!isVisible));
    passwordToggle.querySelector(".public-password-eye-slash").hidden = !isVisible;
  });

  const updateCapsLockWarning = (event) => {
    if (capsWarning) capsWarning.hidden = !event.getModifierState("CapsLock");
  };
  password?.addEventListener("keydown", updateCapsLockWarning);
  password?.addEventListener("keyup", updateCapsLockWarning);
  password?.addEventListener("blur", () => {
    if (capsWarning) capsWarning.hidden = true;
  });

  const facebookButton = document.querySelector("[data-facebook-sdk-login]");
  const facebookError = document.getElementById("publicFacebookSdkError");
  if (facebookButton) {
    let facebookSdkReady = false;
    let facebookLoginPending = false;
    const defaultLabel = facebookButton.querySelector("span")?.textContent || "Continue with Facebook";
    const setFacebookBusy = (busy) => {
      facebookLoginPending = busy;
      facebookButton.setAttribute("aria-busy", String(busy));
      const label = facebookButton.querySelector("span");
      if (label) label.textContent = busy ? "Connecting to Facebook…" : defaultLabel;
    };
    const showFacebookError = (message) => {
      if (!facebookError) return;
      facebookError.textContent = message;
      facebookError.hidden = false;
    };
    const postFacebookToken = async (accessToken) => {
      try {
        const response = await fetch("/auth/facebook/sdk-login", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accessToken,
            state: facebookButton.dataset.facebookSdkState
          })
        });
        if (!response.headers.get("content-type")?.includes("application/json")) {
          window.location.assign(facebookButton.href);
          return;
        }
        const result = await response.json();
        if (!response.ok) {
          if (typeof result.state === "string") facebookButton.dataset.facebookSdkState = result.state;
          throw new Error(result.error || "Facebook sign-in could not be completed. Please try again.");
        }
        const destination = new URL(result.redirect, window.location.origin);
        if (destination.origin !== window.location.origin || !destination.pathname.startsWith("/")) {
          throw new Error("Facebook returned an invalid sign-in destination.");
        }
        window.location.assign(`${destination.pathname}${destination.search}${destination.hash}`);
      } catch (error) {
        setFacebookBusy(false);
        showFacebookError(error instanceof Error ? error.message : "Facebook sign-in could not be completed. Please try again.");
      }
    };
    const handleFacebookLogin = (response) => {
      const accessToken = response?.authResponse?.accessToken;
      if (!accessToken) {
        setFacebookBusy(false);
        return;
      }
      postFacebookToken(accessToken);
    };

    window.fbAsyncInit = () => {
      window.FB.init({
        appId: facebookButton.dataset.facebookAppId,
        cookie: true,
        xfbml: false,
        version: "v21.0"
      });
      facebookSdkReady = true;
    };
    facebookButton.addEventListener("click", (event) => {
      if (!facebookSdkReady || facebookLoginPending) return;
      event.preventDefault();
      if (facebookError) facebookError.hidden = true;
      setFacebookBusy(true);
      window.FB.getLoginStatus((status) => {
        if (status.status === "connected" && status.authResponse?.accessToken) {
          handleFacebookLogin(status);
          return;
        }
        window.FB.login(handleFacebookLogin, { scope: "email,public_profile" });
      }, true);
    });
  }
})();
