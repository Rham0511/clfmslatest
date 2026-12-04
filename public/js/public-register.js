(() => {
  const panel = document.getElementById("publicRegisterPanel");
  const form = panel?.querySelector('form[action="/register"]');
  if (!panel || !form) return;

  const button = panel.querySelector("#registerButton");
  const buttonLabel = panel.querySelector("#registerButtonLabel");
  const googleMark = panel.querySelector("#registerGoogleMark");
  const facebookMark = panel.querySelector("#registerFacebookMark");
  const loading = panel.querySelector("#registerLoading");
  const loadingTitle = panel.querySelector("#registerLoadingTitle");
  const loadingMessage = panel.querySelector("#registerLoadingMessage");
  const manualFields = panel.querySelector("#registerManualFields");
  const authHint = panel.querySelector("#registerAuthHint");
  const authMethodButtons = Array.from(panel.querySelectorAll("[data-register-auth-method]"));
  const steps = Array.from(panel.querySelectorAll("[data-register-step]"));
  const markers = Array.from(panel.querySelectorAll("[data-register-marker]"));
  const googleAuthAvailable = panel.dataset.googleAuthAvailable === "true";
  const facebookAuthAvailable = panel.dataset.facebookAuthAvailable === "true";
  let registrationMethod = "manual";
  let currentStep = 1;

  [panel.querySelector("#registerPassword"), panel.querySelector("#registerConfirmPassword")].forEach((input) => {
    const warning = panel.querySelector(`#${input?.id}CapsLockWarning`);
    if (!input || !warning) return;
    const updateWarning = (event) => {
      warning.hidden = !event.getModifierState("CapsLock");
    };
    input.addEventListener("keydown", updateWarning);
    input.addEventListener("keyup", updateWarning);
    input.addEventListener("blur", () => {
      warning.hidden = true;
    });
  });

  panel.querySelectorAll("[data-password-toggle]").forEach((toggle) => {
    toggle.addEventListener("click", () => {
      const input = panel.querySelector(`#${toggle.dataset.passwordToggle}`);
      if (!input) return;
      const isVisible = input.type === "text";
      input.type = isVisible ? "password" : "text";
      toggle.setAttribute("aria-label", isVisible ? "Show password" : "Hide password");
      toggle.setAttribute("aria-pressed", String(!isVisible));
      toggle.querySelector(".register-password-eye-slash").hidden = !isVisible;
    });
  });

  const findStep = (stepNumber) => steps.find((step) => Number(step.dataset.registerStep) === stepNumber);

  const syncRegistrationMethod = (respectCurrentStep = true) => {
    const isManual = registrationMethod === "manual";
    if (manualFields) manualFields.hidden = !isManual;
    manualFields?.querySelectorAll("input").forEach((field) => {
      const fieldStep = Number(field.closest("[data-register-step]")?.dataset.registerStep);
      field.required = isManual;
      field.disabled = !isManual || (respectCurrentStep && fieldStep !== currentStep);
    });

    authMethodButtons.forEach((methodButton) => {
      methodButton.setAttribute("aria-pressed", String(methodButton.dataset.registerAuthMethod === registrationMethod));
    });
    if (button) {
      button.dataset.authMethod = registrationMethod;
      button.disabled = (registrationMethod === "google" && !googleAuthAvailable)
        || (registrationMethod === "facebook" && !facebookAuthAvailable);
    }
    if (buttonLabel) {
      buttonLabel.textContent = registrationMethod === "google"
        ? "Continue with Google"
        : registrationMethod === "facebook"
          ? "Continue with Facebook"
          : "Create Account";
    }
    if (googleMark) googleMark.hidden = registrationMethod !== "google";
    if (facebookMark) facebookMark.hidden = registrationMethod !== "facebook";
    if (authHint) {
      authHint.textContent = registrationMethod === "google"
        ? "Use a verified Google account. Google will confirm your email."
        : registrationMethod === "facebook"
          ? "Use a Facebook account with an email address. Facebook will confirm it."
          : "We will send a 6-digit verification code to your email.";
    }
  };

  authMethodButtons.forEach((methodButton) => {
    methodButton.addEventListener("click", () => {
      const method = methodButton.dataset.registerAuthMethod;
      if (method === "google" && !googleAuthAvailable) return;
      if (method === "facebook" && !facebookAuthAvailable) return;
      registrationMethod = method === "google" || method === "facebook" ? method : "manual";
      syncRegistrationMethod();
    });
  });

  const setStep = (stepNumber) => {
    currentStep = stepNumber;
    steps.forEach((step) => {
      const isActive = Number(step.dataset.registerStep) === stepNumber;
      step.hidden = !isActive;
      step.querySelectorAll("input, select, textarea").forEach((field) => {
        field.disabled = !isActive;
      });
    });
    syncRegistrationMethod();

    markers.forEach((marker) => {
      const markerStep = Number(marker.dataset.registerMarker);
      marker.classList.toggle("is-active", markerStep === stepNumber);
      marker.classList.toggle("is-complete", markerStep < stepNumber);
      if (markerStep === stepNumber) marker.setAttribute("aria-current", "step");
      else marker.removeAttribute("aria-current");
    });

    if (!panel.hidden) {
      findStep(stepNumber)
        ?.querySelector('input:not([type="hidden"]):not([type="checkbox"]), select')
        ?.focus({ preventScroll: true });
    }
  };

  const validateStep = (stepNumber, shouldReport = true) => {
    const step = findStep(stepNumber);
    if (!step) return true;
    const password = step.querySelector('input[name="password"]');
    const confirmPassword = step.querySelector('input[name="confirmPassword"]');
    if (password && confirmPassword) {
      confirmPassword.setCustomValidity(password.value === confirmPassword.value ? "" : "Passwords do not match.");
    }
    const invalid = step.querySelector("input:invalid, select:invalid, textarea:invalid");
    if (!invalid) return true;
    if (shouldReport) invalid.reportValidity();
    return false;
  };

  panel.querySelectorAll("[data-register-next]").forEach((next) => {
    next.addEventListener("click", () => {
      if (!validateStep(currentStep)) return;
      if (currentStep < steps.length) setStep(currentStep + 1);
    });
  });

  panel.querySelectorAll("[data-register-prev]").forEach((previous) => {
    previous.addEventListener("click", () => {
      if (currentStep > 1) setStep(currentStep - 1);
    });
  });

  form.addEventListener("submit", (event) => {
    if (currentStep < steps.length) {
      event.preventDefault();
      if (validateStep(currentStep)) setStep(currentStep + 1);
      return;
    }

    steps.forEach((step) => {
      step.querySelectorAll("input, select, textarea").forEach((field) => {
        field.disabled = false;
      });
    });
    syncRegistrationMethod(false);

    const invalidStep = steps.find((step) => !validateStep(Number(step.dataset.registerStep), false));
    if (invalidStep) {
      event.preventDefault();
      const stepNumber = Number(invalidStep.dataset.registerStep);
      setStep(stepNumber);
      findStep(stepNumber)?.querySelector(":invalid")?.reportValidity();
      return;
    }

    form.action = registrationMethod === "google"
      ? "/auth/google/register"
      : registrationMethod === "facebook"
        ? "/auth/facebook/register"
        : "/register";
    if (button) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      if (buttonLabel) {
        buttonLabel.textContent = registrationMethod === "manual"
          ? "Sending code…"
          : `Redirecting to ${registrationMethod === "google" ? "Google" : "Facebook"}…`;
      }
    }
    if (loading) loading.hidden = false;
    if (loadingTitle && registrationMethod !== "manual") {
      loadingTitle.textContent = `Connecting to ${registrationMethod === "google" ? "Google" : "Facebook"}…`;
    }
    if (loadingMessage && registrationMethod !== "manual") {
      loadingMessage.textContent = ` Your student details will be saved after ${registrationMethod === "google" ? "Google" : "Facebook"} verifies your email.`;
    }
  });

  syncRegistrationMethod();
  setStep(1);

  if (panel.querySelector(".register-message.is-error")) {
    if (loading) loading.hidden = true;
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      if (buttonLabel) buttonLabel.textContent = "Create Account";
    }
  }
})();
