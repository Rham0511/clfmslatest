
      /*
    MIT License
    
    Copyright (c) 2025 Christian I. Cabrera || XianFire Framework
    Mindoro State University - Philippines

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
    */
    
import bcryptjs from "bcryptjs";
import { Op } from "sequelize";
import fs from "fs";
import path from "path";
import { User } from "../models/userModel.js";
import { isEntityArchived } from "../models/archiveRecords.js";
import { logAuditEntry } from "./auditController.js";
import {
  claimStudentPCStationForLogin,
  endUserStationSessions,
  syncStudentPCStationSessionExpiry
} from "./pcStationController.js";
import crypto from 'crypto';
import { sendMail, sendOtpMail } from '../utils/mailer.js';
import { getPcStationIdentifierFromRequest } from "../utils/pcStationQr.js";
import { readQrLinkToken } from "../utils/qrLinkToken.js";
import {
  isSocialManagedProfilePhoto,
  saveFacebookProfilePhoto,
  saveGoogleProfilePhoto
} from "../utils/socialProfilePhoto.js";
// ─── Helpers ────────────────────────────────────────────────────────────────

const getSafeRedirectTarget = (redirectTo) => {
  if (typeof redirectTo !== "string") return null;
  const trimmed = redirectTo.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return null;
  return trimmed;
};

const isEquipmentQrRedirect = (redirectTo) =>
  typeof redirectTo === "string" &&
  (/^\/equipment\/(?:uid|s)\/[A-Za-z0-9_-]+$/.test(redirectTo) ||
    /^\/equipment\/view\/[^/?#]+$/.test(redirectTo));

const isPcStationQrRedirect = (redirectTo) =>
  typeof redirectTo === "string" &&
  /^\/pc-station\/(?:uid|s)\/[A-Za-z0-9_-]+\/?$/.test(redirectTo);

const getPcStationTokenFromRedirect = (redirectTo) => {
  const match = String(redirectTo || "").match(/^\/pc-station\/(?:uid|s)\/([A-Za-z0-9_-]+)\/?$/);
  return match?.[1] || null;
};

const REMEMBER_ME_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const regenerateSession = (req) => new Promise((resolve, reject) => {
  req.session.regenerate((error) => error ? reject(error) : resolve());
});

const setRememberMeCookie = (req, rememberMe) => {
  req.session.cookie.maxAge = rememberMe ? REMEMBER_ME_MAX_AGE_MS : null;
};

/** Generate a cryptographically random 6-digit OTP string */
const generateOtp = () => String(crypto.randomInt(100000, 999999));

/** OTP valid for 10 minutes */
const OTP_TTL_MS = 10 * 60 * 1000;
const ALLOWED_STUDENT_YEARS = ["1st Year", "2nd Year", "3rd Year", "4th Year"];
const ALLOWED_STUDENT_SECTIONS = ["F1", "F2", "F3"];
const ALLOWED_STUDENT_PROGRAMS = new Set(["BSIT", "BSCPE"]);

const normalizeStudentYear = (value) => {
  const normalized = String(value || "").trim().toLocaleLowerCase();
  return ALLOWED_STUDENT_YEARS.find((year) => year.toLocaleLowerCase() === normalized) || null;
};

const normalizeStudentSection = (value) => {
  const normalized = String(value || "").trim().replace(/\s+/g, " ").toLocaleUpperCase();
  return ALLOWED_STUDENT_SECTIONS.find((section) => section === normalized) || null;
};

const getSmtpErrorMessage = (error) => {
  const message = String(error?.message || '').toLowerCase();
  if (message.includes('smtp not configured') || message.includes('not configured')) {
    return 'Email could not be sent because SMTP is not configured. Please set SMTP_HOST, SMTP_USER, and SMTP_PASS in your .env file, then restart the app.';
  }
  if (message.includes('invalid login') || message.includes('badcredentials') || message.includes('username and password not accepted')) {
    return 'Email could not be sent because your SMTP credentials were rejected. Please verify SMTP_USER and SMTP_PASS.';
  }
  return 'Email could not be sent right now. Please check your SMTP configuration and try again.';
};

// ─── Role helpers ────────────────────────────────────────────────────────────

export const normalizeUserRole = (role) => {
  const normalized = String(role || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (["admin", "administrator"].includes(normalized)) return "admin";
  if (["superadmin", "centraladmin", "systemadmin"].includes(normalized)) return "admin";
  if (["faculty", "faculties", "instructor", "instructors"].includes(normalized)) return "faculty";
  if (normalized === "technician") return "technician";
  if (normalized === "student") return "student";
  return null;
};

export const normalizeCampusValue = (campus) => {
  const allowed = ["Bongabong", "Victoria", "Calapan"];
  const normalized = String(campus ?? "").trim();
  if (!normalized) return null;

  const withoutCampusSuffix = normalized.replace(/\s*campus\s*$/i, "").trim();
  const canonicalValue = withoutCampusSuffix || normalized;
  const match = allowed.find((option) => option.toLowerCase() === canonicalValue.toLowerCase());
  return match || null;
};

const getGoogleOAuthConfig = () => {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const redirectUri = String(process.env.GOOGLE_REDIRECT_URI || "").trim();
  if (!clientId || !clientSecret || !redirectUri) return null;

  try {
    const callback = new URL(redirectUri);
    if (
      callback.pathname !== "/auth/google/callback" ||
      callback.search ||
      callback.hash ||
      (process.env.NODE_ENV === "production" && callback.protocol !== "https:")
    ) return null;
  } catch {
    return null;
  }

  return { clientId, clientSecret, redirectUri };
};

const isGoogleOAuthConfigured = () => Boolean(getGoogleOAuthConfig());

const FACEBOOK_AUTH_ENABLED = false;

const getFacebookOAuthConfig = () => {
  if (!FACEBOOK_AUTH_ENABLED) return null;

  const clientId = String(process.env.FACEBOOK_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.FACEBOOK_CLIENT_SECRET || "").trim();
  const redirectUri = String(process.env.FACEBOOK_REDIRECT_URI || "").trim();
  if (!clientId || !clientSecret || !redirectUri) return null;

  try {
    const callback = new URL(redirectUri);
    if (
      callback.pathname !== "/auth/facebook/callback" ||
      callback.search ||
      callback.hash ||
      (process.env.NODE_ENV === "production" && callback.protocol !== "https:")
    ) return null;
  } catch {
    return null;
  }

  return { clientId, clientSecret, redirectUri };
};

const isFacebookOAuthConfigured = () => Boolean(getFacebookOAuthConfig());
const saveSession = (req) => new Promise((resolve, reject) => {
  req.session.save((error) => error ? reject(error) : resolve());
});

const verifyFacebookAccessToken = async (accessToken, config) => {
  const debugUrl = new URL("https://graph.facebook.com/v21.0/debug_token");
  debugUrl.search = new URLSearchParams({
    input_token: accessToken,
    access_token: `${config.clientId}|${config.clientSecret}`
  }).toString();
  const debugResponse = await fetch(debugUrl, { signal: AbortSignal.timeout(10000) });
  if (!debugResponse.ok) throw new Error("Facebook access token could not be verified");
  const debugResult = await debugResponse.json();
  const tokenData = debugResult?.data;
  if (
    tokenData?.is_valid !== true ||
    String(tokenData.app_id || "") !== config.clientId ||
    typeof tokenData.user_id !== "string" ||
    (Number(tokenData.expires_at) > 0 && Number(tokenData.expires_at) <= Math.floor(Date.now() / 1000))
  ) {
    throw new Error("Facebook access token is invalid for this app");
  }

  const profileUrl = new URL("https://graph.facebook.com/v21.0/me");
  profileUrl.search = new URLSearchParams({
    fields: "id,name,email,picture.type(large)",
    access_token: accessToken
  }).toString();
  const profileResponse = await fetch(profileUrl, { signal: AbortSignal.timeout(10000) });
  if (!profileResponse.ok) throw new Error("Facebook profile could not be verified");
  const identity = await profileResponse.json();
  if (
    identity?.id !== tokenData.user_id ||
    typeof identity.email !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email)
  ) {
    throw new Error("Facebook did not return a verified account email");
  }
  return identity;
};

const downloadFacebookProfilePhoto = async (identity) => {
  const pictureUrl = identity?.picture?.data?.url;
  if (typeof pictureUrl !== "string" || !pictureUrl) return null;
  try {
    return await saveFacebookProfilePhoto(pictureUrl);
  } catch (error) {
    console.warn("[Facebook OAuth] Profile photo could not be saved:", error?.message || error);
    return null;
  }
};

const downloadGoogleProfilePhoto = async (identity) => {
  const pictureUrl = identity?.picture;
  if (typeof pictureUrl !== "string" || !pictureUrl) return null;
  try {
    return await saveGoogleProfilePhoto(pictureUrl);
  } catch (error) {
    console.warn("[Google OAuth] Profile photo could not be saved:", error?.message || error);
    return null;
  }
};

const updateSocialProfilePhotoIfDefault = async (user, identity, provider) => {
  if (user.photo && !isSocialManagedProfilePhoto(user.photo)) return;
  const photo = provider === "Google"
    ? await downloadGoogleProfilePhoto(identity)
    : await downloadFacebookProfilePhoto(identity);
  if (!photo) return;
  try {
    await user.update({ photo });
  } catch (error) {
    console.warn(`[${provider} OAuth] Profile photo could not be linked to the account:`, error?.message || error);
  }
};

const getGoogleStudentRegistration = (body) => {
  const registration = {
    name: String(body?.name || "").trim(),
    student_number: String(body?.student_number || "").trim(),
    program: String(body?.program || "").trim().toUpperCase(),
    year: normalizeStudentYear(body?.year),
    section: normalizeStudentSection(body?.section),
    campus: null,
    rememberMe: ["on", "true", "1"].includes(String(body?.rememberMe || "").trim().toLowerCase())
  };

  if (!registration.name || !registration.student_number) {
    return { error: "Please provide your full name and Student ID." };
  }
  if (!ALLOWED_STUDENT_PROGRAMS.has(registration.program)) {
    return { error: "Please select BSIT or BSCPE as your program." };
  }
  if (!registration.year || !registration.section) {
    return { error: "Please select a valid year level and section from F1 to F3." };
  }
  return { registration };
};

const ALLOWED_COLLEGES = new Set(["IABE", "CBM", "CCS", "CAS", "CTE", "CCJE", "CAAF", "IF", "GS"]);

const redirectAfterLogin = (req, res, fallback = "/student/dashboard") => {
  const redirectTo = getSafeRedirectTarget(req.session.redirectTo);
  delete req.session.redirectTo;
  return res.redirect(redirectTo || fallback);
};

const claimStudentStationForAuthentication = async (req, user) => {
  if (normalizeUserRole(user.role) !== "student") return { success: true, claimed: false };
  try {
    const scannedValue = String(
      req.session?.pendingPcStationToken ||
      getPcStationIdentifierFromRequest(req) ||
      getPcStationTokenFromRedirect(req.session?.redirectTo) ||
      ""
    ).trim();
    if (scannedValue) {
      const result = await claimStudentPCStationForLogin(user, scannedValue);
      return { ...result, claimed: result.success, newlyStarted: result.newlyStarted };
    }
    return {
      success: true,
      claimed: false,
      sessionExpiresAt: await syncStudentPCStationSessionExpiry(req, user.id)
    };
  } catch (error) {
    console.error("[LOGIN] Failed to validate the student's PC station:", error);
    return {
      success: false,
      status: 503,
      error: "Unable to verify an active PC station. Please try again."
    };
  }
};

const releaseNewStudentStationClaim = async (userId, claim) => {
  if (!claim?.newlyStarted || !claim.setId) return;
  try {
    await endUserStationSessions(
      userId,
      "The login could not be completed after claiming the PC station.",
      claim.setId
    );
  } catch (error) {
    console.error("[LOGIN] Failed to release PC station after login failure:", error);
  }
};

const rejectStudentStationAuthentication = (req, res, user, stationClaim) => {
  const isOccupied = /currently (?:in use|occupied)/i.test(String(stationClaim?.error || ""));
  if (normalizeUserRole(user?.role) !== "student") {
    req.flash("error_msg", stationClaim.error);
    return res.redirect("/login");
  }
  const stationToken = String(
    req.session?.pendingPcStationToken ||
    getPcStationIdentifierFromRequest(req) ||
    getPcStationTokenFromRedirect(req.session?.redirectTo) ||
    ""
  ).trim();
  const destination = isOccupied && stationToken
    ? `/pc-station/uid/${encodeURIComponent(stationToken)}/status`
    : "/login?notice=pc-station-unavailable";

  return req.session.destroy((error) => {
    res.clearCookie("connect.sid");
    if (error) {
      console.error("[LOGIN] Failed to clear session after PC station authentication was rejected:", error);
      return res.status(500).send("Unable to clear the login session. Please try again.");
    }
    return res.redirect(destination);
  });
};

// ─── Page renders ────────────────────────────────────────────────────────────

export const getPublicLoginAuthContext = async (req) => {
  const facebookConfig = getFacebookOAuthConfig();
  let facebookSdkState = null;
  if (facebookConfig) {
    facebookSdkState = crypto.randomBytes(32).toString("base64url");
    req.session.facebookSdkState = facebookSdkState;
    try {
      await saveSession(req);
    } catch (error) {
      console.error("[Facebook SDK] Failed to save login state:", error);
      delete req.session.facebookSdkState;
      facebookSdkState = null;
    }
  }
  return {
    googleAuthAvailable: isGoogleOAuthConfigured(),
    facebookAuthAvailable: Boolean(facebookConfig),
    facebookSdkAppId: facebookConfig?.clientId || "",
    facebookSdkState
  };
};

export const loginPage = async (req, res) => {
  res.set("Cache-Control", "no-store");
  const scannedIdentifier = getPcStationIdentifierFromRequest(req);
  const requestedStation = String(
    scannedIdentifier || req.session?.pendingPcStationToken || ""
  ).trim();
  if (
    requestedStation &&
    req.session?.pendingPcStationAvailableToken !== requestedStation
  ) {
    req.session.redirectTo = `/pc-station/uid/${encodeURIComponent(requestedStation)}`;
    req.session.pendingPcStationToken = requestedStation;
    return req.session.save(() =>
      res.redirect(`/pc-station/uid/${encodeURIComponent(requestedStation)}/status`)
    );
  }
  if (!req.session?.redirectTo && scannedIdentifier) {
    const isOpaqueToken = Boolean(readQrLinkToken(scannedIdentifier, "pc-station"));
    req.session.redirectTo = isOpaqueToken
      ? `/pc-station/uid/${encodeURIComponent(scannedIdentifier)}`
      : `/pc-station/${encodeURIComponent(scannedIdentifier)}`;
    req.session.pendingPcStationToken = scannedIdentifier;
  }
  const pendingPcStationToken = String(
    req.session?.pendingPcStationToken || scannedIdentifier || ""
  ).trim();
  if (pendingPcStationToken) req.session.pendingPcStationToken = pendingPcStationToken;
  const authContext = await getPublicLoginAuthContext(req);
  return res.render("home", {
    title: "Login | ComLab",
    publicAuthView: "login",
    showLogin: true,
    isEquipmentLogin: isEquipmentQrRedirect(req.session?.redirectTo),
    isPcStationLogin: isPcStationQrRedirect(req.session?.redirectTo),
    pendingPcStationToken,
    pcStationNotice: req.query?.notice === "pc-station-occupied"
      ? "PC station currently in use. Please choose another PC station."
      : req.query?.notice === "pc-station-unavailable"
        ? "We couldn't verify this PC station. You can sign in without one or scan a valid station QR code."
        : null,
    ...authContext
  });
};
export const registerPage     = async (req, res) => {
  const isEquipmentRegistration = isEquipmentQrRedirect(req.session?.redirectTo);
  const pendingPcStationToken = String(req.session?.pendingPcStationToken || "").trim();
  const authContext = await getPublicLoginAuthContext(req);
  return res.render("home", {
    title: "Register | ComLab",
    publicAuthView: "register",
    showLogin: false,
    showRegister: true,
    isEquipmentRegistration,
    pendingPcStationToken,
    ...authContext
  });
};
export const forgotPasswordPage = (req, res) => res.render("forgotpassword", { title: "Forgot Password" });
export const dashboardPage = async (req, res) => {
  if (!req.session?.userId) return res.redirect("/login");

  try {
    const user = await User.findByPk(req.session.userId, { attributes: ["role"] });
    const role = normalizeUserRole(user?.role);

    if (role === "student") return res.redirect("/student/dashboard");
    if (role === "faculty") return res.redirect("/faculty-dashboard");
    if (role === "technician") return res.redirect("/technician-dashboard");
    if (role === "admin") return res.redirect("/admin-dashboard");

    req.flash("error_msg", "This account has an unsupported role. Please contact an administrator.");
    return res.redirect("/login");
  } catch (error) {
    console.error("[DASHBOARD] Failed to resolve the user's role:", error);
    return res.status(500).send("Unable to load your dashboard. Please try again.");
  }
};

// ─── Login ───────────────────────────────────────────────────────────────────

export const loginUser = async (req, res) => {
  console.log("[LOGIN] Login attempt started");
  const rawEmail = String(req.body?.email ?? "");
  const rawPassword = String(req.body?.password ?? "");
  const normalizedEmail = rawEmail.trim().toLowerCase();
  const normalizedPassword = rawPassword.trim();
  console.log("[LOGIN] Email:", normalizedEmail);

  const user = await User.findOne({ where: { email: normalizedEmail } });
  console.log("[LOGIN] User found:", !!user);
  if (!user) {
    await logAuditEntry(req, {
      action: "Failed Login",
      module: "Authentication",
      description: `Failed login attempt for ${normalizedEmail}: user not found.`
    });
    req.flash("error_msg", "User not found. Please register first.");
    return res.redirect("/login");
  }

  const match = await bcryptjs.compare(normalizedPassword, user.password);
  console.log("[LOGIN] Password match:", match);
  if (!match) {
    await logAuditEntry(req, {
      action: "Failed Login",
      module: "Authentication",
      description: `Failed login attempt for ${normalizedEmail}: incorrect password.`
    });
    req.flash("error_msg", "Incorrect password. Please try again.");
    return res.redirect("/login");
  }

  const normalizedRole = normalizeUserRole(user.role);
  if (!normalizedRole) {
    req.flash("error_msg", "This account has an unsupported role. Please contact an administrator.");
    return res.redirect("/login");
  }
  if (
    ["faculty", "instructor"].includes(normalizedRole) &&
    await isEntityArchived("faculty-account", user.id)
  ) {
    req.flash("error_msg", "This Faculty account is archived. Please contact an administrator.");
    return res.redirect("/login");
  }
  console.log("[LOGIN] Normalized role:", normalizedRole);
  console.log("[LOGIN] Email verified:", user.email_verified);

  // Block unverified accounts
  if (!user.email_verified) {
    console.log("[LOGIN] Email not verified, redirecting to login");
    req.flash('error_msg', 'Please verify your email address before logging in.');
    return res.redirect('/login');
  }

  const stationClaim = await claimStudentStationForAuthentication(req, user);
  if (!stationClaim.success) {
    return rejectStudentStationAuthentication(req, res, user, stationClaim);
  }
  const redirectTo = stationClaim.claimed ? null : getSafeRedirectTarget(req.session.redirectTo);
  const pendingPcStationToken = stationClaim.claimed
    ? ""
    : String(
        req.session.pendingPcStationToken ||
        getPcStationIdentifierFromRequest(req) ||
        ""
      ).trim();
  const rememberMe = ["on", "true", "1"].includes(String(req.body?.rememberMe || "").trim().toLowerCase());
  try {
    await regenerateSession(req);
  } catch (error) {
    console.error("[LOGIN] Failed to rotate session after authentication:", error);
    await releaseNewStudentStationClaim(user.id, stationClaim);
    req.flash("error_msg", "Login failed. Please try again.");
    return res.redirect("/login");
  }
  if (redirectTo) req.session.redirectTo = redirectTo;
  if (pendingPcStationToken) req.session.pendingPcStationToken = pendingPcStationToken;

  console.log("[LOGIN] Setting session variables");
  req.session.userId   = user.id;
  req.session.userRole = normalizedRole;
  req.session.userCampus = user.campus || null;
  if (stationClaim.sessionExpiresAt) {
    req.session.pcStationSessionExpiresAt = stationClaim.sessionExpiresAt;
  }
  setRememberMeCookie(req, rememberMe);
  console.log("[LOGIN] Session userId:", req.session.userId);
  const storedRole = ["superadmin", "centraladmin", "systemadmin"].includes(
    String(user.role || "").trim().toLowerCase().replace(/[\s_-]+/g, "")
  ) ? user.role : normalizedRole;
  try {
    await user.update({ last_login_at: new Date(), role: storedRole });
    await logAuditEntry(req, {
      action: "Login",
      module: "Authentication",
      description: `User ${user.email} logged in successfully.`
    });
  } catch (error) {
    console.error("[LOGIN] Failed to finalize account login:", error);
    await releaseNewStudentStationClaim(user.id, stationClaim);
    req.flash("error_msg", "Login failed. Please try again.");
    return res.redirect("/login");
  }

  console.log("[LOGIN] About to save session");
  // Explicitly save session before redirect to ensure userRole persists
  return req.session.save(async (err) => {
    if (err) {
      console.error("[LOGIN] Session save error:", err);
      await releaseNewStudentStationClaim(user.id, stationClaim);
      req.flash("error_msg", "Login failed. Please try again.");
      return res.redirect("/login");
    }
    console.log("[LOGIN] Session saved successfully, redirecting to dashboard");
    if (stationClaim.claimed) {
      return redirectAfterLogin(req, res, "/dashboard");
    }
    if (normalizedRole === "technician") return redirectAfterLogin(req, res, "/technician-dashboard");
    if (normalizedRole === "student")    return redirectAfterLogin(req, res, "/student/dashboard");
    if (normalizedRole === "faculty")    return redirectAfterLogin(req, res, "/faculty-dashboard");
    return redirectAfterLogin(req, res, "/admin-dashboard");
  });
};

const beginGoogleOAuth = async (req, res, intent, registration = null) => {
  const config = getGoogleOAuthConfig();
  if (!config) {
    req.flash("error_msg", "Google sign-in is not configured yet. Please use manual email or contact the system administrator.");
    return res.redirect(intent === "register" ? "/register" : "/login");
  }

  const state = crypto.randomBytes(32).toString("base64url");
  req.session.googleOAuth = {
    state,
    intent,
    registration,
    createdAt: Date.now()
  };

  try {
    await saveSession(req);
  } catch (error) {
    console.error("[Google OAuth] Failed to save OAuth state:", error);
    req.flash("error_msg", "Unable to start Google sign-in. Please try again.");
    return res.redirect(intent === "register" ? "/register" : "/login");
  }

  const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorizationUrl.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account"
  }).toString();
  return res.redirect(authorizationUrl.toString());
};

export const startGoogleLogin = (req, res) => beginGoogleOAuth(req, res, "login");

const beginFacebookOAuth = async (req, res, intent, registration = null) => {
  const config = getFacebookOAuthConfig();
  if (!config) {
    req.flash("error_msg", "Facebook sign-in is temporarily unavailable. Please use email and password or Google sign-in.");
    return res.redirect(intent === "register" ? "/register" : "/login");
  }

  const state = crypto.randomBytes(32).toString("base64url");
  req.session.facebookOAuth = {
    state,
    intent,
    registration,
    createdAt: Date.now()
  };

  try {
    await saveSession(req);
  } catch (error) {
    console.error("[Facebook OAuth] Failed to save OAuth state:", error);
    req.flash("error_msg", "Unable to start Facebook sign-in. Please try again.");
    return res.redirect(intent === "register" ? "/register" : "/login");
  }

  const authorizationUrl = new URL("https://www.facebook.com/v21.0/dialog/oauth");
  authorizationUrl.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "email,public_profile",
    state
  }).toString();
  return res.redirect(authorizationUrl.toString());
};

export const startFacebookLogin = (req, res) => beginFacebookOAuth(req, res, "login");

export const startFacebookRegistration = (req, res) => {
  const { registration, error } = getGoogleStudentRegistration(req.body);
  if (error) {
    req.flash("error_msg", error);
    return res.redirect("/register");
  }
  return beginFacebookOAuth(req, res, "register", registration);
};

export const facebookSdkLogin = async (req, res) => {
  const config = getFacebookOAuthConfig();
  if (!config) {
    return res.status(503).json({ error: "Facebook sign-in is not configured." });
  }

  let expectedOrigin;
  try {
    expectedOrigin = new URL(config.redirectUri).origin;
  } catch {
    return res.status(503).json({ error: "Facebook sign-in is not configured." });
  }
  if (req.get("origin") !== expectedOrigin) {
    return res.status(403).json({ error: "This Facebook sign-in request could not be verified." });
  }
  if (!req.is("application/json")) {
    return res.status(415).json({ error: "Facebook sign-in request must use JSON." });
  }

  const accessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken.trim() : "";
  const suppliedState = Buffer.from(String(req.body?.state || ""));
  const expectedState = Buffer.from(String(req.session?.facebookSdkState || ""));
  const isStateValid = expectedState.length > 0 &&
    suppliedState.length === expectedState.length &&
    crypto.timingSafeEqual(suppliedState, expectedState);
  if (!isStateValid || accessToken.length === 0 || accessToken.length > 4096) {
    return res.status(403).json({ error: "Facebook sign-in expired or could not be verified. Reload the page and try again." });
  }

  delete req.session.facebookSdkState;
  try {
    await saveSession(req);
  } catch (error) {
    console.error("[Facebook SDK] Failed to consume login state:", error);
    return res.status(500).json({ error: "Facebook sign-in could not be verified. Please try again." });
  }

  const returnFreshState = async (status, message) => {
    const state = crypto.randomBytes(32).toString("base64url");
    req.session.facebookSdkState = state;
    try {
      await saveSession(req);
      return res.status(status).json({ error: message, state });
    } catch (error) {
      console.error("[Facebook SDK] Failed to refresh login state:", error);
      return res.status(500).json({ error: "Facebook sign-in could not be completed. Reload the page and try again." });
    }
  };

  try {
    const identity = await verifyFacebookAccessToken(accessToken, config);
    const user = await User.findOne({
      where: { email: identity.email.trim().toLowerCase() }
    });
    if (!user || !normalizeUserRole(user.role)) {
      return await returnFreshState(401, "No ComLab account was found for this Facebook email. Please register as a student first.");
    }

    const normalizedRole = normalizeUserRole(user.role);
    if (normalizedRole === "faculty" && await isEntityArchived("faculty-account", user.id)) {
      return await returnFreshState(403, "This Faculty account is archived. Please contact an administrator.");
    }
    await updateSocialProfilePhotoIfDefault(user, identity, "Facebook");
    return await completeGoogleAuthentication(
      req,
      res,
      user,
      false,
      "Facebook Login",
      "Facebook",
      true
    );
  } catch (error) {
    console.error("[Facebook SDK] Sign-in failed:", error);
    return await returnFreshState(401, "Facebook sign-in could not be completed. Please try again or use the standard Facebook sign-in.");
  }
};

export const startGoogleRegistration = (req, res) => {
  const { registration, error } = getGoogleStudentRegistration(req.body);
  if (error) {
    req.flash("error_msg", error);
    return res.redirect("/register");
  }
  return beginGoogleOAuth(req, res, "register", registration);
};

const completeGoogleAuthentication = async (req, res, user, rememberMe, action, provider = "Google", jsonResponse = false) => {
  const normalizedRole = normalizeUserRole(user.role);
  const stationClaim = await claimStudentStationForAuthentication(req, user);
  if (!stationClaim.success) {
    if (jsonResponse) {
      return res.status(stationClaim.status || 409).json({
        error: stationClaim.error || "Unable to verify an active PC station. Please try again."
      });
    }
    return rejectStudentStationAuthentication(req, res, user, stationClaim);
  }
  const redirectTo = stationClaim.claimed ? null : getSafeRedirectTarget(req.session.redirectTo);
  const pendingPcStationToken = stationClaim.claimed
    ? ""
    : String(req.session.pendingPcStationToken || "").trim();

  try {
    await user.update({
      email_verified: true,
      verification_token: null,
      verification_expires_at: null,
      otp_code: null,
      otp_expires_at: null,
      otp_purpose: null,
      last_login_at: new Date()
    });
  } catch (error) {
    console.error(`[${provider} OAuth] Failed to update the authenticated account:`, error);
    await releaseNewStudentStationClaim(user.id, stationClaim);
    if (jsonResponse) {
      return res.status(500).json({ error: `${provider} sign-in could not be completed. Please try again.` });
    }
    req.flash("error_msg", "Google sign-in could not be completed. Please try again.");
    return res.redirect("/login");
  }
  try {
    await regenerateSession(req);
  } catch (error) {
    console.error(`[${provider} OAuth] Failed to rotate session after authentication:`, error);
    await releaseNewStudentStationClaim(user.id, stationClaim);
    if (jsonResponse) {
      return res.status(500).json({ error: `${provider} sign-in could not be completed. Please try again.` });
    }
    req.flash("error_msg", "Google sign-in could not be completed. Please try again.");
    return res.redirect("/login");
  }
  if (redirectTo) req.session.redirectTo = redirectTo;
  if (pendingPcStationToken) req.session.pendingPcStationToken = pendingPcStationToken;
  req.session.userId = user.id;
  req.session.userRole = normalizedRole;
  req.session.userCampus = user.campus || null;
  if (stationClaim.sessionExpiresAt) {
    req.session.pcStationSessionExpiresAt = stationClaim.sessionExpiresAt;
  }
  setRememberMeCookie(req, rememberMe);
  try {
    await logAuditEntry(req, {
      action,
      module: "Authentication",
      resourceId: user.id,
      description: `User ${user.email} authenticated with ${provider}.`
    });
  } catch (error) {
    console.error(`[${provider} OAuth] Failed to record the authenticated login:`, error);
    await releaseNewStudentStationClaim(user.id, stationClaim);
    if (jsonResponse) {
      return res.status(500).json({ error: `${provider} sign-in could not be completed. Please try again.` });
    }
    req.flash("error_msg", "Google sign-in could not be completed. Please try again.");
    return res.redirect("/login");
  }

  return req.session.save(async (error) => {
    if (error) {
      console.error(`[${provider} OAuth] Failed to save authenticated session:`, error);
      await releaseNewStudentStationClaim(user.id, stationClaim);
      if (jsonResponse) {
        return res.status(500).json({ error: `${provider} sign-in could not be completed. Please try again.` });
      }
      req.flash("error_msg", "Google sign-in could not be completed. Please try again.");
      return res.redirect("/login");
    }
    if (jsonResponse) {
      const fallback = stationClaim.claimed
        ? "/dashboard"
        : normalizedRole === "technician"
          ? "/technician-dashboard"
          : normalizedRole === "student"
            ? "/student/dashboard"
            : normalizedRole === "faculty"
              ? "/faculty-dashboard"
              : "/admin-dashboard";
      const destination = redirectTo || fallback;
      delete req.session.redirectTo;
      return res.json({ redirect: destination });
    }
    if (stationClaim.claimed) return redirectAfterLogin(req, res, "/dashboard");
    if (normalizedRole === "technician") return redirectAfterLogin(req, res, "/technician-dashboard");
    if (normalizedRole === "student") return redirectAfterLogin(req, res, "/student/dashboard");
    if (normalizedRole === "faculty") return redirectAfterLogin(req, res, "/faculty-dashboard");
    return redirectAfterLogin(req, res, "/admin-dashboard");
  });
};

const registerGoogleStudent = async (req, res, registration, identity) => {
  const normalizedEmail = String(identity.email).trim().toLowerCase();
  const existingUser = await User.findOne({ where: { email: normalizedEmail } });
  if (existingUser?.email_verified) {
    req.flash("error_msg", "This Google account already has a ComLab account. Please sign in instead.");
    return res.redirect("/login");
  }
  if (existingUser && normalizeUserRole(existingUser.role) !== "student") {
    req.flash("error_msg", "This Google account cannot be used for student registration. Please contact an administrator.");
    return res.redirect("/register");
  }

  const existingStudent = await User.findOne({
    where: {
      student_number: registration.student_number,
      ...(existingUser ? { id: { [Op.ne]: existingUser.id } } : {})
    }
  });
  if (existingStudent) {
    req.flash("error_msg", "That Student ID is already registered.");
    return res.redirect("/register");
  }

  let photo = existingUser?.photo || null;
  if (!photo || isSocialManagedProfilePhoto(photo)) {
    photo = await downloadGoogleProfilePhoto(identity) || photo;
  }
  const studentData = {
    name: registration.name || String(identity.name || "").trim() || identity.email,
    email: normalizedEmail,
    role: "student",
    photo,
    student_number: registration.student_number,
    college: null,
    program: registration.program,
    year: registration.year,
    section: registration.section,
    campus: registration.campus,
    email_verified: true,
    verification_token: null,
    verification_expires_at: null,
    otp_code: null,
    otp_expires_at: null,
    otp_purpose: null
  };

  let user;
  if (existingUser) {
    await existingUser.update(studentData);
    user = existingUser;
  } else {
    const unusablePassword = await bcryptjs.hash(crypto.randomBytes(32).toString("hex"), 12);
    user = await User.create({
      ...studentData,
      password: unusablePassword,
      last_login_at: null
    });
  }

  await logAuditEntry(req, {
    action: "User Created",
    module: "User Management",
    resourceId: user.id,
    description: `New student account created for ${user.email} using verified Google sign-in.`,
    details: {
      email: user.email,
      role: "student",
      campus: registration.campus,
      program: registration.program
    }
  });
  return completeGoogleAuthentication(
    req,
    res,
    user,
    registration.rememberMe,
    existingUser ? "Google Account Verified" : "Google Registration",
    "Google"
  );
};

const registerFacebookStudent = async (req, res, registration, identity) => {
  const normalizedEmail = String(identity.email).trim().toLowerCase();
  const existingUser = await User.findOne({ where: { email: normalizedEmail } });
  if (existingUser?.email_verified) {
    req.flash("error_msg", "This Facebook account already has a ComLab account. Please sign in instead.");
    return res.redirect("/login");
  }
  if (existingUser && normalizeUserRole(existingUser.role) !== "student") {
    req.flash("error_msg", "This Facebook account cannot be used for student registration. Please contact an administrator.");
    return res.redirect("/register");
  }

  const existingStudent = await User.findOne({
    where: {
      student_number: registration.student_number,
      ...(existingUser ? { id: { [Op.ne]: existingUser.id } } : {})
    }
  });
  if (existingStudent) {
    req.flash("error_msg", "That Student ID is already registered.");
    return res.redirect("/register");
  }

  let photo = existingUser?.photo || null;
  if (!photo || isSocialManagedProfilePhoto(photo)) {
    photo = await downloadFacebookProfilePhoto(identity) || photo;
  }
  const studentData = {
    name: registration.name || String(identity.name || "").trim() || identity.email,
    email: normalizedEmail,
    role: "student",
    photo,
    student_number: registration.student_number,
    college: null,
    program: registration.program,
    year: registration.year,
    section: registration.section,
    campus: registration.campus,
    email_verified: true,
    verification_token: null,
    verification_expires_at: null,
    otp_code: null,
    otp_expires_at: null,
    otp_purpose: null
  };

  let user;
  if (existingUser) {
    await existingUser.update(studentData);
    user = existingUser;
  } else {
    const unusablePassword = await bcryptjs.hash(crypto.randomBytes(32).toString("hex"), 12);
    user = await User.create({
      ...studentData,
      password: unusablePassword,
      last_login_at: null
    });
  }

  await logAuditEntry(req, {
    action: "User Created",
    module: "User Management",
    resourceId: user.id,
    description: `New student account created for ${user.email} using verified Facebook sign-in.`,
    details: {
      email: user.email,
      role: "student",
      campus: registration.campus,
      program: registration.program
    }
  });
  return completeGoogleAuthentication(
    req,
    res,
    user,
    registration.rememberMe,
    existingUser ? "Facebook Account Verified" : "Facebook Registration",
    "Facebook"
  );
};

export const facebookOAuthCallback = async (req, res) => {
  const flow = req.session.facebookOAuth;
  delete req.session.facebookOAuth;
  const redirectTo = flow?.intent === "register" ? "/register" : "/login";
  const suppliedState = Buffer.from(String(req.query?.state || ""));
  const expectedState = Buffer.from(String(flow?.state || ""));
  const isStateValid = expectedState.length > 0 &&
    suppliedState.length === expectedState.length &&
    crypto.timingSafeEqual(suppliedState, expectedState);

  try {
    await saveSession(req);
  } catch (error) {
    console.error("[Facebook OAuth] Failed to consume OAuth state:", error);
    req.flash("error_msg", "Facebook sign-in could not be verified. Please try again.");
    return res.redirect(redirectTo);
  }

  if (!flow || !isStateValid || !Number.isFinite(flow.createdAt) || Date.now() - flow.createdAt > 10 * 60 * 1000) {
    req.flash("error_msg", "Facebook sign-in expired or could not be verified. Please try again.");
    return res.redirect(redirectTo);
  }
  if (req.query?.error) {
    req.flash("error_msg", "Facebook sign-in was cancelled. You can try again or use manual email.");
    return res.redirect(redirectTo);
  }

  const config = getFacebookOAuthConfig();
  if (!config) {
    req.flash("error_msg", "Facebook sign-in is not configured yet. Please use manual email or contact the system administrator.");
    return res.redirect(redirectTo);
  }

  try {
    const tokenResponse = await fetch("https://graph.facebook.com/v21.0/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(req.query?.code || ""),
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!tokenResponse.ok) throw new Error("Facebook token exchange failed");
    const tokens = await tokenResponse.json();
    if (!tokens.access_token) throw new Error("Facebook token response did not include an access token");

    const profileUrl = new URL("https://graph.facebook.com/v21.0/me");
    profileUrl.search = new URLSearchParams({
      fields: "id,name,email,picture.type(large)",
      access_token: tokens.access_token
    }).toString();
    const profileResponse = await fetch(profileUrl, { signal: AbortSignal.timeout(10000) });
    if (!profileResponse.ok) throw new Error("Facebook user profile lookup failed");
    const identity = await profileResponse.json();
    if (
      typeof identity.id !== "string" ||
      typeof identity.email !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email)
    ) {
      req.flash("error_msg", "Facebook did not provide an email address. Please use another account or manual registration.");
      return res.redirect(redirectTo);
    }
    if (flow.intent === "register" && flow.registration) {
      return await registerFacebookStudent(req, res, flow.registration, identity);
    }
    if (flow.intent !== "login") {
      req.flash("error_msg", "This Facebook sign-in request is invalid. Please try again.");
      return res.redirect("/login");
    }

    const user = await User.findOne({ where: { email: identity.email.trim().toLowerCase() } });
    if (!user || !normalizeUserRole(user.role)) {
      req.flash("error_msg", "No ComLab account was found for this Facebook email. Please register as a student first.");
      return res.redirect("/login");
    }
    const normalizedRole = normalizeUserRole(user.role);
    if (normalizedRole === "faculty" && await isEntityArchived("faculty-account", user.id)) {
      req.flash("error_msg", "This Faculty account is archived. Please contact an administrator.");
      return res.redirect("/login");
    }
    await updateSocialProfilePhotoIfDefault(user, identity, "Facebook");
    return await completeGoogleAuthentication(req, res, user, false, "Facebook Login", "Facebook");
  } catch (error) {
    console.error("[Facebook OAuth] Authentication failed:", error);
    req.flash("error_msg", "Facebook sign-in could not be completed. Please try again or use manual email.");
    return res.redirect(redirectTo);
  }
};

export const googleOAuthCallback = async (req, res) => {
  const flow = req.session.googleOAuth;
  delete req.session.googleOAuth;
  const redirectTo = flow?.intent === "register" ? "/register" : "/login";
  const suppliedState = Buffer.from(String(req.query?.state || ""));
  const expectedState = Buffer.from(String(flow?.state || ""));
  const isStateValid = expectedState.length > 0 &&
    suppliedState.length === expectedState.length &&
    crypto.timingSafeEqual(suppliedState, expectedState);

  try {
    await saveSession(req);
  } catch (error) {
    console.error("[Google OAuth] Failed to consume OAuth state:", error);
    req.flash("error_msg", "Google sign-in could not be verified. Please try again.");
    return res.redirect(redirectTo);
  }

  if (
    !flow ||
    !isStateValid ||
    !Number.isFinite(flow.createdAt) ||
    Date.now() - flow.createdAt > 10 * 60 * 1000
  ) {
    req.flash("error_msg", "Google sign-in expired or could not be verified. Please try again.");
    return res.redirect(redirectTo);
  }
  if (req.query?.error) {
    req.flash("error_msg", "Google sign-in was cancelled. You can try again or use manual email.");
    return res.redirect(redirectTo);
  }

  const config = getGoogleOAuthConfig();
  if (!config) {
    req.flash("error_msg", "Google sign-in is not configured yet. Please use manual email or contact the system administrator.");
    return res.redirect(redirectTo);
  }

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(req.query?.code || ""),
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code"
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!tokenResponse.ok) {
      console.error("[Google OAuth] Token exchange failed with status:", tokenResponse.status);
      throw new Error("Google token exchange failed");
    }
    const tokens = await tokenResponse.json();
    if (!tokens.access_token) throw new Error("Google token response did not include an access token");

    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(10000)
    });
    if (!profileResponse.ok) {
      console.error("[Google OAuth] User profile lookup failed with status:", profileResponse.status);
      throw new Error("Google user profile lookup failed");
    }
    const identity = await profileResponse.json();
    if (
      typeof identity.sub !== "string" ||
      typeof identity.email !== "string" ||
      identity.email_verified !== true ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email)
    ) {
      req.flash("error_msg", "Google did not provide a verified email address. Please try another account.");
      return res.redirect(redirectTo);
    }

    if (flow.intent === "register" && flow.registration) {
      return await registerGoogleStudent(req, res, flow.registration, identity);
    }
    if (flow.intent !== "login") {
      req.flash("error_msg", "This Google sign-in request is invalid. Please try again.");
      return res.redirect("/login");
    }

    const user = await User.findOne({ where: { email: identity.email.trim().toLowerCase() } });
    if (!user || !normalizeUserRole(user.role)) {
      req.flash("error_msg", "No ComLab account was found for this Google email. Please register as a student first.");
      return res.redirect("/login");
    }
    const normalizedRole = normalizeUserRole(user.role);
    if (
      normalizedRole === "faculty" &&
      await isEntityArchived("faculty-account", user.id)
    ) {
      req.flash("error_msg", "This Faculty account is archived. Please contact an administrator.");
      return res.redirect("/login");
    }
    await updateSocialProfilePhotoIfDefault(user, identity, "Google");
    return await completeGoogleAuthentication(req, res, user, false, "Google Login");
  } catch (error) {
    console.error("[Google OAuth] Authentication failed:", error);
    req.flash("error_msg", "Google sign-in could not be completed. Please try again or use manual email.");
    return res.redirect(redirectTo);
  }
};

// ─── Registration with OTP ───────────────────────────────────────────────────

export const registerUser = async (req, res) => {
  const { name, email, password, confirmPassword, role, student_number, program, year, section } = req.body;
  const equipmentQrRegistration = isEquipmentQrRedirect(req.session?.redirectTo);
  const requestedRole = String(role || "").trim();
  if (requestedRole && normalizeUserRole(requestedRole) !== "student") {
    req.flash("error_msg", "Public registration is limited to Student accounts. Please contact an administrator for staff access.");
    return res.redirect("/register");
  }
  const normalizedRole = "student";
  const officialStudentId = String(student_number || "").trim();
  const normalizedProgram = String(program || "").trim();
  const normalizedYear = normalizeStudentYear(year);
  const normalizedSection = normalizeStudentSection(section);

  if (!String(name || "").trim() || !String(email || "").trim() || !password || !confirmPassword) {
    req.flash("error_msg", "Please complete all required registration fields.");
    return res.redirect("/register");
  }

  if (password !== confirmPassword) {
    req.flash("error_msg", "Passwords do not match.");
    return res.redirect("/register");
  }

  if (!officialStudentId) {
    req.flash("error_msg", "Student ID is required for student registration.");
    return res.redirect("/register");
  }

  if (!ALLOWED_STUDENT_PROGRAMS.has(normalizedProgram.toUpperCase())) {
    req.flash("error_msg", "Please select BSIT or BSCPE as your program.");
    return res.redirect("/register");
  }

  if (!normalizedYear || !normalizedSection) {
    req.flash("error_msg", "Students must provide their program, a valid year level, and a section from F1 to F3.");
    return res.redirect("/register");
  }
  const storedProgram = normalizedProgram.toUpperCase();

  const normalizedEmail = String(email).trim().toLowerCase();
  const existingUser = await User.findOne({ where: { email: normalizedEmail } });
  if (existingUser && existingUser.email_verified) {
    req.flash("error_msg", "An account with that email already exists.");
    return res.redirect("/register");
  }

  if (officialStudentId) {
    const existingStudent = await User.findOne({
      where: {
        student_number: officialStudentId,
        ...(existingUser ? { id: { [Op.ne]: existingUser.id } } : {})
      }
    });
    if (existingStudent) {
      req.flash("error_msg", "That Student ID is already registered.");
      return res.redirect("/register");
    }
  }

  const hashed         = await bcryptjs.hash(password, 8);
  const otp            = generateOtp();
  const otpExpiresAt   = new Date(Date.now() + OTP_TTL_MS);

  let user;
  if (existingUser && !existingUser.email_verified) {
    // Re-use the pending account, refresh OTP
    await existingUser.update({
      name,
      password: hashed,
      role: normalizedRole,
      student_number: officialStudentId || null,
      college: null,
      program: storedProgram,
      year: normalizedYear,
      section: normalizedSection,
      campus: null,
      otp_code: otp,
      otp_expires_at: otpExpiresAt,
      otp_purpose: 'registration'
    });
    user = existingUser;
  } else {
    user = await User.create({
      name,
      email: normalizedEmail,
      password: hashed,
      role: normalizedRole,
      student_number: officialStudentId || null,
      college: null,
      program: storedProgram,
      year: normalizedYear,
      section: normalizedSection,
      campus: null,
      last_login_at: null,
      email_verified: false,
      otp_code: otp,
      otp_expires_at: otpExpiresAt,
      otp_purpose: 'registration'
    });
  }

  await logAuditEntry(req, {
    action: "User Created",
    module: "User Management",
    resourceId: user.id,
    description: `New user account created for ${user.email} (${normalizedRole}) — OTP verification required.`,
    details: { email: user.email, role: normalizedRole, campus: null, college: null, program: storedProgram }
  });

  console.log(`[auth] OTP generated for registration: ${normalizedEmail}`);

  try {
    await sendOtpMail({ to: normalizedEmail, name, otp, purpose: 'registration' });
    console.log('[auth] OTP email sent successfully.');
  } catch (err) {
    console.error(`[auth] OTP email failed for ${normalizedEmail}:`, err?.message || err);
    // Delete user if we couldn't send the OTP (they can retry registration)
    await user.destroy().catch(() => {});
    req.flash('error_msg', getSmtpErrorMessage(err));
    return res.redirect('/register');
  }

  // Store email in session so the OTP page knows who to verify
  req.session.otpEmail   = normalizedEmail;
  req.session.otpPurpose = 'registration';
  req.session.rememberAfterRegistration = equipmentQrRegistration &&
    ["on", "true", "1"].includes(String(req.body?.rememberMe || "").trim().toLowerCase());
  return res.redirect('/verify-otp');
};

// ─── OTP Verification (registration & password reset) ────────────────────────

export const verifyOtpPage = (req, res) => {
  const email   = req.session.otpEmail;
  const purpose = req.session.otpPurpose;
  if (!email || !purpose) {
    req.flash('error_msg', 'Session expired. Please start again.');
    return res.redirect('/register');
  }
  const maskedEmail = email.replace(/(.{2})(.*)(@.*)/, '$1***$3');
  const isPasswordReset = purpose === 'password_reset';
  return res.render('verify-otp', {
    title: isPasswordReset ? 'Verify Reset Code' : 'Verify Your Email',
    maskedEmail,
    purpose,
    isPasswordReset
  });
};

export const verifyOtp = async (req, res) => {
  const email   = req.session.otpEmail;
  const purpose = req.session.otpPurpose;

  if (!email || !purpose) {
    req.flash('error_msg', 'Session expired. Please start again.');
    return res.redirect('/register');
  }

  // Collect digits — support both combined `otp` field and individual digit fields
  let enteredOtp = req.body.otp;
  if (!enteredOtp) {
    const digits = ['d1','d2','d3','d4','d5','d6'].map(k => (req.body[k] || '').trim());
    enteredOtp = digits.join('');
  }
  enteredOtp = String(enteredOtp || '').trim();

  if (!/^\d{6}$/.test(enteredOtp)) {
    req.flash('error_msg', 'Please enter the complete 6-digit code.');
    return res.redirect('/verify-otp');
  }

  const user = await User.findOne({ where: { email, otp_purpose: purpose } });

  if (!user) {
    req.flash('error_msg', 'Invalid request. Please start again.');
    return res.redirect(purpose === 'password_reset' ? '/forgot-password' : '/register');
  }

  if (!user.otp_code || user.otp_code !== enteredOtp) {
    req.flash('error_msg', 'Incorrect code. Please try again.');
    return res.redirect('/verify-otp');
  }

  if (user.otp_expires_at && new Date() > new Date(user.otp_expires_at)) {
    req.flash('error_msg', 'Your code has expired. Please request a new one.');
    await user.update({ otp_code: null, otp_expires_at: null, otp_purpose: null });
    return res.redirect(purpose === 'password_reset' ? '/forgot-password' : '/register');
  }

  if (purpose === 'registration') {
    await user.update({
      email_verified: true,
      otp_code: null,
      otp_expires_at: null,
      otp_purpose: null
    });
    await logAuditEntry(req, {
      action: 'Email Verified',
      module: 'Authentication',
      resourceId: user.id,
      description: `User ${user.email} verified their email via OTP.`
    });
    const pendingPcStationToken = String(req.session.pendingPcStationToken || "").trim();
    if (pendingPcStationToken && normalizeUserRole(user.role) === "student") {
      const stationClaim = await claimStudentStationForAuthentication(req, user);
      if (!stationClaim.success) {
        return rejectStudentStationAuthentication(req, res, user, stationClaim);
      }
      const rememberMe = req.session.rememberAfterRegistration === true;
      try {
        await regenerateSession(req);
      } catch (error) {
        console.error("[auth] Failed to create a session after PC station registration:", error);
        await releaseNewStudentStationClaim(user.id, stationClaim);
        req.flash('error_msg', 'Your email is verified. Please log in to continue to the scanned PC station.');
        return res.redirect('/login');
      }
      req.session.userId = user.id;
      req.session.userRole = "student";
      req.session.userCampus = user.campus || null;
      if (stationClaim.sessionExpiresAt) {
        req.session.pcStationSessionExpiresAt = stationClaim.sessionExpiresAt;
      }
      setRememberMeCookie(req, rememberMe);
      try {
        await user.update({ last_login_at: new Date() });
        await logAuditEntry(req, {
          action: "Login",
          module: "Authentication",
          resourceId: user.id,
          description: `User ${user.email} logged in after PC station QR registration and email verification.`
        });
      } catch (error) {
        console.error("[auth] Failed to finalize login after PC station registration:", error);
        await releaseNewStudentStationClaim(user.id, stationClaim);
        req.flash('error_msg', 'Your email is verified. Please log in to continue to the scanned PC station.');
        return res.redirect('/login');
      }
      return req.session.save(async (error) => {
        if (error) {
          console.error("[auth] Failed to save session after PC station registration:", error);
          await releaseNewStudentStationClaim(user.id, stationClaim);
          req.flash('error_msg', 'Your email is verified. Please log in to continue to the scanned PC station.');
          return res.redirect('/login');
        }
        return redirectAfterLogin(req, res, "/dashboard");
      });
    }
    const equipmentRedirect = isEquipmentQrRedirect(req.session.redirectTo) &&
      ["student", "faculty"].includes(normalizeUserRole(user.role));
    if (equipmentRedirect) {
      const redirectTo = getSafeRedirectTarget(req.session.redirectTo);
      const rememberMe = req.session.rememberAfterRegistration === true;
      try {
        await regenerateSession(req);
      } catch (error) {
        console.error("[auth] Failed to create a session after equipment QR registration:", error);
        req.flash('error_msg', 'Your email is verified. Please log in to continue to the scanned equipment.');
        return res.redirect('/login');
      }
      if (redirectTo) req.session.redirectTo = redirectTo;
      req.session.userId = user.id;
      req.session.userRole = normalizeUserRole(user.role);
      req.session.userCampus = user.campus || null;
      setRememberMeCookie(req, rememberMe);
      await user.update({ last_login_at: new Date() });
      await logAuditEntry(req, {
        action: "Login",
        module: "Authentication",
        resourceId: user.id,
        description: `User ${user.email} logged in after equipment QR registration and email verification.`
      });
      return req.session.save((error) => {
        if (error) {
          console.error("[auth] Failed to save session after equipment QR registration:", error);
          req.flash('error_msg', 'Your email is verified. Please log in to continue to the scanned equipment.');
          return res.redirect('/login');
        }
        return redirectAfterLogin(req, res, "/faculty-dashboard");
      });
    }
    delete req.session.otpEmail;
    delete req.session.otpPurpose;
    delete req.session.rememberAfterRegistration;
    req.flash('success_msg', 'Email verified! You can now log in.');
    return res.redirect('/login');
  }

  if (purpose === 'password_reset') {
    // A valid reset OTP proves access to this email address. Mark it verified
    // so the login guard does not reject the account after the reset flow.
    // Clear the OTP so it can't be reused, keep a reset token in session
    const resetToken = crypto.randomBytes(32).toString('hex');
    await user.update({
      email_verified: true,
      otp_code: null,
      otp_expires_at: null,
      otp_purpose: null,
      verification_token: resetToken,
      verification_expires_at: new Date(Date.now() + 15 * 60 * 1000) // 15 min
    });
    delete req.session.otpEmail;
    delete req.session.otpPurpose;
    req.session.resetToken = resetToken;
    req.session.resetEmail = email;
    return res.redirect('/reset-password');
  }
};

export const resendOtp = async (req, res) => {
  const email   = req.session.otpEmail;
  const purpose = req.session.otpPurpose;

  if (!email || !purpose) {
    req.flash('error_msg', 'Session expired. Please start again.');
    return res.redirect('/register');
  }

  const user = await User.findOne({ where: { email } });
  if (!user) {
    req.flash('error_msg', 'Account not found. Please register again.');
    return res.redirect('/register');
  }

  const otp          = generateOtp();
  const otpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  await user.update({ otp_code: otp, otp_expires_at: otpExpiresAt, otp_purpose: purpose });

  try {
    await sendOtpMail({ to: email, name: user.name, otp, purpose });
    req.flash('success_msg', 'A new code has been sent to your email.');
  } catch (err) {
    console.error('[auth] Resend OTP failed:', err?.message || err);
    req.flash('error_msg', getSmtpErrorMessage(err));
  }

  return res.redirect('/verify-otp');
};

// ─── Forgot Password ─────────────────────────────────────────────────────────

export const forgotPassword = async (req, res) => {
  const { email } = req.body;

  if (!email) {
    req.flash('error_msg', 'Please enter your email address.');
    return res.redirect('/forgot-password');
  }

  const user = await User.findOne({ where: { email } });

  // Always show success to avoid email enumeration
  if (!user) {
    req.flash('success_msg', 'If that email is registered, you will receive a reset code shortly.');
    return res.redirect('/forgot-password');
  }

  const otp          = generateOtp();
  const otpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  await user.update({ otp_code: otp, otp_expires_at: otpExpiresAt, otp_purpose: 'password_reset' });

  console.log(`[auth] Password reset OTP generated for: ${email}`);

  try {
    await sendOtpMail({ to: email, name: user.name, otp, purpose: 'password_reset' });
    console.log('[auth] Password reset OTP email sent.');
  } catch (err) {
    console.error(`[auth] Password reset OTP email failed for ${email}:`, err?.message || err);
    req.flash('error_msg', getSmtpErrorMessage(err));
    return res.redirect('/forgot-password');
  }

  req.session.otpEmail   = email;
  req.session.otpPurpose = 'password_reset';
  return res.redirect('/verify-otp');
};

// ─── Reset Password ───────────────────────────────────────────────────────────

export const resetPasswordPage = (req, res) => {
  if (!req.session.resetToken || !req.session.resetEmail) {
    req.flash('error_msg', 'Invalid or expired reset session. Please start again.');
    return res.redirect('/forgot-password');
  }
  return res.render('reset-password', { title: 'Reset Password' });
};

export const resetPassword = async (req, res) => {
  const { password, confirmPassword } = req.body;
  const resetToken = req.session.resetToken;
  const resetEmail = req.session.resetEmail;

  if (!resetToken || !resetEmail) {
    req.flash('error_msg', 'Invalid or expired reset session. Please start again.');
    return res.redirect('/forgot-password');
  }

  if (!password || !confirmPassword) {
    req.flash('error_msg', 'Please fill in both password fields.');
    return res.redirect('/reset-password');
  }

  if (password !== confirmPassword) {
    req.flash('error_msg', 'Passwords do not match.');
    return res.redirect('/reset-password');
  }

  if (password.length < 8) {
    req.flash('error_msg', 'Password must be at least 8 characters.');
    return res.redirect('/reset-password');
  }

  const user = await User.findOne({ where: { email: resetEmail, verification_token: resetToken } });

  if (!user) {
    req.flash('error_msg', 'Reset session not found. Please start again.');
    return res.redirect('/forgot-password');
  }

  if (user.verification_expires_at && new Date() > new Date(user.verification_expires_at)) {
    req.flash('error_msg', 'Reset session expired. Please start again.');
    await user.update({ verification_token: null, verification_expires_at: null });
    return res.redirect('/forgot-password');
  }

  const hashed = await bcryptjs.hash(password, 8);
  await user.update({
    password: hashed,
    email_verified: true,
    verification_token: null,
    verification_expires_at: null
  });

  await logAuditEntry(req, {
    action: 'Password Reset',
    module: 'Authentication',
    resourceId: user.id,
    actorUserId: user.id,
    actorName: user.name,
    actorRole: user.role,
    description: `User ${user.email} successfully reset their password and verified their email through OTP.`
  });

  delete req.session.resetToken;
  delete req.session.resetEmail;

  req.flash('success_msg', 'Password reset successfully. You can now log in with your new password.');
  return res.redirect('/login');
};

// ─── Legacy token-based email verify (kept for backward compat) ───────────────

export const verifyEmail = async (req, res) => {
  const { token } = req.params;
  if (!token) {
    req.flash('error_msg', 'Invalid verification link.');
    return res.redirect('/login');
  }
  const user = await User.findOne({ where: { verification_token: token } });
  if (!user) {
    return res.render('verify-result', { title: 'Verification', success: false, message: 'Invalid or already-used verification link.' });
  }
  if (user.email_verified) {
    return res.render('verify-result', { title: 'Verification', success: true, message: 'Email already verified. You may log in.' });
  }
  if (user.verification_expires_at && new Date() > new Date(user.verification_expires_at)) {
    return res.render('verify-result', { title: 'Verification', success: false, message: 'Verification link expired. Please request a new verification.' });
  }
  await user.update({ email_verified: true, verification_token: null, verification_expires_at: null });
  await logAuditEntry(req, { action: 'Email Verified', module: 'Authentication', resourceId: user.id, description: `User ${user.email} verified their email.` });
  return res.render('verify-result', { title: 'Verification', success: true, message: 'Email verified successfully. You may now log in.' });
};

// ─── Profile & Photo ──────────────────────────────────────────────────────────

export const updateProfile = async (req, res) => {
  if (!req.session?.userId) {
    if (req.accepts("html")) {
      req.flash("error_msg", "Please log in to update your profile.");
      return res.redirect("/login");
    }
    return res.status(401).json({ success: false, error: "Please log in to update your profile." });
  }

  const user = await User.findByPk(req.session.userId, { attributes: ["id", "name", "role", "student_number", "college", "program", "year", "section", "campus"] });
  if (!user) {
    return res.status(404).json({ success: false, error: "User account was not found." });
  }

  const payload = {};
  if (Object.prototype.hasOwnProperty.call(req.body, "name")) {
    const name = String(req.body.name || "").trim().replace(/\s+/g, " ");
    const nameParts = name.split(" ").filter(Boolean);
    const genericNames = new Set(["technician", "lab technician", "laboratory technician", "n/a"]);
    if (name.length > 120 || nameParts.length < 2 || genericNames.has(name.toLocaleLowerCase())) {
      return res.status(400).json({
        success: false,
        error: "Enter your full name with at least a first name and last name."
      });
    }
    payload.name = name;
  }

  for (const field of ["program", "year", "section"]) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) {
      payload[field] = String(req.body[field] || "").trim() || null;
    }
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "program")) {
    if (normalizeUserRole(user.role) !== "student") {
      return res.status(403).json({ success: false, error: "Only Student accounts can update a course." });
    }
    const program = String(req.body.program || "").trim().toUpperCase();
    if (!ALLOWED_STUDENT_PROGRAMS.has(program)) {
      return res.status(400).json({ success: false, error: "Please select a valid course." });
    }
    payload.program = program;
  }

  if (normalizeUserRole(user.role) === "student" &&
      ["year", "section"].some((field) => Object.prototype.hasOwnProperty.call(req.body, field))) {
    const normalizedYear = normalizeStudentYear(
      Object.prototype.hasOwnProperty.call(req.body, "year") ? payload.year : user.year
    );
    const normalizedSection = normalizeStudentSection(
      Object.prototype.hasOwnProperty.call(req.body, "section") ? payload.section : user.section
    );
    if (!normalizedYear || !normalizedSection || normalizedSection.length > 30) {
      return res.status(400).json({
        success: false,
        error: "Student year level must be 1st–4th Year and section must be F1, F2, or F3."
      });
    }
    payload.year = normalizedYear;
    payload.section = normalizedSection;
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "college")) {
    if (!["student", "faculty"].includes(normalizeUserRole(user.role))) {
      return res.status(403).json({ success: false, error: "Only Student and Faculty accounts can update a college or institute." });
    }
    const college = String(req.body.college || "").trim().toUpperCase();
    if (!ALLOWED_COLLEGES.has(college)) {
      return res.status(400).json({ success: false, error: "Please select a valid college or institute." });
    }
    payload.college = college;
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "campus")) {
    if (normalizeUserRole(user.role) !== "student") {
      return res.status(403).json({ success: false, error: "Only Student accounts can update a campus." });
    }
    const rawCampus = String(req.body.campus || "").trim();
    const campus = rawCampus ? normalizeCampusValue(rawCampus) : null;
    if (rawCampus && !campus) {
      return res.status(400).json({ success: false, error: "Please select Bongabong, Victoria, or Calapan campus." });
    }
    payload.campus = campus;
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "student_number")) {
    const officialStudentId = String(req.body.student_number || "").trim();
    if (!officialStudentId && String(user.student_number || "").trim()) {
      return res.status(400).json({ success: false, error: "An existing Student ID cannot be cleared." });
    }

    if (officialStudentId) {
      const existingStudent = await User.findOne({
        where: {
          student_number: officialStudentId,
          id: { [Op.ne]: user.id }
        },
        attributes: ["id"]
      });
      if (existingStudent) {
        return res.status(409).json({ success: false, error: "That Student ID is already registered." });
      }
    }

    payload.student_number = officialStudentId || null;
  }

  const fieldLabels = {
    name: "Full name",
    student_number: "Student ID",
    program: "Course",
    year: "Year",
    section: "Section",
    campus: "Campus",
    college: "College / Institute"
  };
  const changedPayload = Object.fromEntries(Object.entries(payload).filter(([field, value]) => {
    const existingValue = user[field] ?? null;
    const nextValue = value ?? null;
    return String(existingValue ?? "").trim() !== String(nextValue ?? "").trim();
  }));

  try {
    if (Object.keys(changedPayload).length) {
      await User.update(changedPayload, { where: { id: user.id } });
    }
  } catch (error) {
    if (error?.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ success: false, error: "That Student ID is already registered." });
    }
    throw error;
  }
  if (Object.keys(changedPayload).length) {
    const changedLabels = Object.keys(changedPayload).map((field) => fieldLabels[field] || field);
    await logAuditEntry(req, {
      action: "User Updated",
      module: "User Management",
      resourceId: user.id,
      description: `Profile updated for user ${user.id}. Changed fields: ${changedLabels.join(", ")}.`
    });
  }
  if (Object.prototype.hasOwnProperty.call(payload, "campus")) {
    req.session.userCampus = payload.campus;
  }

  if (req.accepts("html")) {
    req.flash("success_msg", "Profile updated successfully.");
    return res.redirect("/student/profile");
  }
  return res.json({
    success: true,
    profile: {
      ...changedPayload,
      name: payload.name ?? user.name ?? "",
      student_number: payload.student_number ?? user.student_number ?? null,
      college: payload.college ?? user.college ?? null,
      program: payload.program ?? user.program ?? "",
      year: payload.year ?? user.year ?? "",
      section: payload.section ?? user.section ?? "",
      campus: Object.prototype.hasOwnProperty.call(payload, "campus") ? payload.campus : user.campus ?? null
    }
  });
};

export const logoutUser = async (req, res) => {
  if (req.session?.userId) {
    try {
      await endUserStationSessions(req.session.userId);
    } catch (error) {
      console.error("[LOGOUT] Failed to close active PC station sessions:", error);
    }
  }
  await logAuditEntry(req, {
    action: "Logout",
    module: "Authentication",
    description: `User ${req.session?.userId || 'unknown'} logged out.`
  });
  return req.session.destroy((error) => {
    if (error) {
      console.error("[LOGOUT] Failed to destroy the session:", error);
      return res.status(500).send("Unable to complete logout. Please try again.");
    }
    return res.redirect("/login");
  });
};

export const uploadStudentPhoto = async (req, res) => {
  if (!req.session?.userId) {
    return res.status(401).json({ success: false, error: "Please log in to upload a profile photo." });
  }

  const { image, fileName } = req.body || {};
  if (!image || typeof image !== "string" || !image.startsWith("data:image/")) {
    return res.status(400).json({ success: false, error: "Invalid image data." });
  }

  const user = await User.findByPk(req.session.userId);
  if (!user) {
    return res.status(404).json({ success: false, error: "User not found." });
  }

  const matches = image.match(/^data:(image\/(jpeg|jpg|png|webp));base64,(.*)$/i);
  if (!matches) {
    return res.status(400).json({ success: false, error: "Invalid image upload format." });
  }

  const mimeType = matches[1].toLowerCase();
  const base64Data = matches[3];
  const acceptedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

  if (!acceptedTypes.includes(mimeType)) {
    return res.status(400).json({ success: false, error: "Only JPG, JPEG, PNG, and WEBP images are allowed." });
  }

  const imageBuffer = Buffer.from(base64Data, "base64");
  const maxSizeBytes = 5 * 1024 * 1024;
  if (imageBuffer.length > maxSizeBytes) {
    return res.status(400).json({ success: false, error: "Image file size must be 5MB or less." });
  }

  const uploadDir = path.join(process.cwd(), "public", "uploads", "profiles");
  await fs.promises.mkdir(uploadDir, { recursive: true });

  const safeBaseName = path.basename(fileName || `${user.id}`);
  const extension    = mimeType.split("/")[1] === "jpeg" ? "jpg" : mimeType.split("/")[1];
  const filename     = `${user.id}-${Date.now()}-${safeBaseName.replace(/[^a-zA-Z0-9.-]/g, "-")}.${extension}`;
  const filePath     = path.join(uploadDir, filename);
  const publicUrl    = `/uploads/profiles/${filename}`;

  try {
    if (user.photo) {
      const previousPath = user.photo.startsWith("/") ? user.photo.slice(1) : user.photo;
      const previousFile = path.join(process.cwd(), "public", previousPath);
      if (previousFile !== filePath && fs.existsSync(previousFile)) {
        await fs.promises.unlink(previousFile).catch(() => {});
      }
    }
    await fs.promises.writeFile(filePath, imageBuffer);
    await User.update({ photo: publicUrl }, { where: { id: user.id } });
    return res.json({ success: true, photo: publicUrl });
  } catch (error) {
    console.error("Failed to save profile photo:", error);
    return res.status(500).json({ success: false, error: "Unable to save the profile photo." });
  }
};
