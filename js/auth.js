import {
    auth,
    db,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signInWithPhoneNumber,
    RecaptchaVerifier,
    sendSignInLinkToEmail,
    signInWithEmailLink,
    isSignInWithEmailLink,
    signOut,
    setPersistence,
    browserLocalPersistence,
    onAuthStateChanged,
    doc,
    setDoc,
    getDoc,
    updateDoc,
    collection,
    addDoc,
    increment
} from "./firebase-config.js";

const EMAIL_LINK_KEY = "anvi_email_link_login";
let skipAutoRedirect = false;
let loginMode = "email";
let phoneConfirmationResult = null;
let otpPhoneE164 = "";
let recaptchaVerifier = null;
let recaptchaWidgetId = null;
const initialUrlParams = new URLSearchParams(window.location.search);
const hasLogoutRequest = initialUrlParams.get("logout") === "1";
const hideAuthLoader = mountAuthLoader();

if (hasLogoutRequest) {
    skipAutoRedirect = true;
}

onAuthStateChanged(auth, (user) => {
    if (user && !skipAutoRedirect) {
        window.location.href = "home.html";
    }
});

window.addEventListener("load", async () => {
    try {
        await processLogoutRequest();
        loadRememberedCredentials();
        applyRegisterAutoOpen();
        initLoginModeSwitch();
        bindLoginHandlers();
        bindRegisterHandler();
        await consumeEmailLinkSignIn();
    } finally {
        hideAuthLoader();
    }
});

function mountAuthLoader() {
    if (!document.body) return () => {};

    const loader = document.createElement("div");
    loader.className = "page-loader";
    loader.setAttribute("role", "status");
    loader.setAttribute("aria-live", "polite");
    loader.innerHTML = `
        <div class="page-loader-card">
            <div class="page-loader-logo"><i class="ri-wallet-3-fill"></i> AnviPayz</div>
            <div class="page-loader-text">Preparing secure login...</div>
            <div class="page-loader-track"><span></span></div>
        </div>`;
    document.body.appendChild(loader);

    let closed = false;
    return () => {
        if (closed) return;
        closed = true;
        loader.classList.add("is-hidden");
        window.setTimeout(() => loader.remove(), 360);
    };
}

function loadRememberedCredentials() {
    const savedEmail = localStorage.getItem("remembered_email");
    const savedPass = localStorage.getItem("remembered_password");

    if (savedEmail && savedPass) {
        const emailField = document.getElementById("login-email");
        const passField = document.getElementById("login-password");
        const remCheck = document.getElementById("remember-me");

        if (emailField) emailField.value = savedEmail;
        if (passField) passField.value = savedPass;
        if (remCheck) remCheck.checked = true;
    }
}

async function processLogoutRequest() {
    if (!hasLogoutRequest) return;

    try {
        await signOut(auth);
    } catch (error) {
        console.warn("Logout fallback:", error?.code || error?.message || error);
    } finally {
        localStorage.removeItem("anvi_last_active");
        const cleaned = new URL(window.location.href);
        cleaned.searchParams.delete("logout");
        history.replaceState(null, "", `${cleaned.pathname}${cleaned.search}${cleaned.hash}`);
        skipAutoRedirect = false;
    }
}

function applyRegisterAutoOpen() {
    const urlParams = new URLSearchParams(window.location.search);
    const autoCode = (urlParams.get("ref") || "").trim().toUpperCase();
    const forceRegisterView = urlParams.get("view") === "register";
    const path = window.location.pathname;

    if (path.includes("register") || autoCode || forceRegisterView) {
        const loginBox = document.getElementById("login-box");
        const regBox = document.getElementById("register-box");

        if (loginBox && regBox) {
            loginBox.classList.add("d-none");
            regBox.classList.remove("d-none");
            document.title = "Join AnviPayz";
        }
    }

    if (autoCode) {
        const referInput = document.getElementById("register-refer");
        if (referInput) referInput.value = autoCode;
    }
}

function initLoginModeSwitch() {
    const emailBtn = document.getElementById("mode-email-btn");
    const mobileBtn = document.getElementById("mode-mobile-btn");

    emailBtn?.addEventListener("click", () => setLoginMode("email"));
    mobileBtn?.addEventListener("click", () => setLoginMode("mobile"));

    setLoginMode("email");
}

function setLoginMode(mode) {
    loginMode = mode === "mobile" ? "mobile" : "email";

    const emailBtn = document.getElementById("mode-email-btn");
    const mobileBtn = document.getElementById("mode-mobile-btn");
    const emailGroup = document.getElementById("login-email-group");
    const passGroup = document.getElementById("login-password-group");
    const metaRow = document.getElementById("login-meta-row");
    const mobileBox = document.getElementById("mobile-login-box");
    const loginBtn = document.getElementById("login-btn");
    const sendEmailCodeBtn = document.getElementById("send-email-code-btn");
    const emailInput = document.getElementById("login-email");
    const passwordInput = document.getElementById("login-password");

    const isEmail = loginMode === "email";

    emailBtn?.classList.toggle("active", isEmail);
    mobileBtn?.classList.toggle("active", !isEmail);

    if (emailGroup) emailGroup.classList.toggle("d-none", !isEmail);
    if (passGroup) passGroup.classList.toggle("d-none", !isEmail);
    if (metaRow) metaRow.classList.toggle("d-none", !isEmail);
    if (mobileBox) mobileBox.classList.toggle("d-none", isEmail);
    if (loginBtn) loginBtn.classList.toggle("d-none", !isEmail);
    if (sendEmailCodeBtn) sendEmailCodeBtn.classList.toggle("d-none", !isEmail);

    if (emailInput) emailInput.required = isEmail;
    if (passwordInput) passwordInput.required = isEmail;
}

function bindLoginHandlers() {
    const loginForm = document.getElementById("login-form");
    const sendEmailCodeBtn = document.getElementById("send-email-code-btn");
    const sendOtpBtn = document.getElementById("mobile-send-otp-btn");
    const verifyOtpBtn = document.getElementById("mobile-verify-otp-btn");

    loginForm?.addEventListener("submit", handleEmailPasswordLogin);
    sendEmailCodeBtn?.addEventListener("click", handleEmailCodeSend);
    sendOtpBtn?.addEventListener("click", handleMobileOtpSend);
    verifyOtpBtn?.addEventListener("click", handleMobileOtpVerify);
}

async function handleEmailPasswordLogin(event) {
    event.preventDefault();
    if (loginMode !== "email") return;

    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    const rememberMe = document.getElementById("remember-me").checked;
    const btn = document.getElementById("login-btn");

    try {
        btn.innerText = "Verifying...";
        btn.disabled = true;
        skipAutoRedirect = false;

        await setPersistence(auth, browserLocalPersistence);
        const userCredential = await signInWithEmailAndPassword(auth, email, password);

        try {
            await updateDoc(doc(db, "users", userCredential.user.uid), {
                lastActive: Date.now()
            });
        } catch (lastActiveError) {
            console.warn("lastActive update skipped:", lastActiveError?.code || lastActiveError?.message || lastActiveError);
        }

        if (rememberMe) {
            localStorage.setItem("remembered_email", email);
            localStorage.setItem("remembered_password", password);
        } else {
            localStorage.removeItem("remembered_email");
            localStorage.removeItem("remembered_password");
        }

        localStorage.setItem("anvi_last_active", Date.now());
    } catch (error) {
        btn.innerText = "Log In with Email";
        btn.disabled = false;

        if (error.code === "auth/invalid-credential") {
            alert("Invalid email or password.");
        } else {
            alert("Login failed: " + error.message);
        }
    }
}

async function handleEmailCodeSend() {
    const email = document.getElementById("login-email").value.trim();
    if (!email) {
        alert("Please enter your email first.");
        return;
    }

    const actionCodeSettings = {
        url: `${window.location.origin}/index.html?emailSignIn=1`,
        handleCodeInApp: true
    };

    try {
        await sendSignInLinkToEmail(auth, email, actionCodeSettings);
        localStorage.setItem(EMAIL_LINK_KEY, email);
        alert("Email login code sent. Check your inbox/spam.");
    } catch (error) {
        alert("Unable to send email code: " + (error?.message || error));
    }
}

async function consumeEmailLinkSignIn() {
    if (!isSignInWithEmailLink(auth, window.location.href)) return;

    let email = localStorage.getItem(EMAIL_LINK_KEY);
    if (!email) {
        email = prompt("Confirm your email to complete login:") || "";
    }
    email = email.trim();

    if (!email) return;

    try {
        skipAutoRedirect = true;
        const result = await signInWithEmailLink(auth, email, window.location.href);
        localStorage.removeItem(EMAIL_LINK_KEY);

        await ensureUserProfile(result.user, {
            email,
            phone: result.user.phoneNumber || ""
        });

        localStorage.setItem("anvi_last_active", Date.now());
        skipAutoRedirect = false;
        window.location.href = "home.html";
    } catch (error) {
        skipAutoRedirect = false;
        alert("Email code login failed: " + (error?.message || error));
    }
}

async function handleMobileOtpSend() {
    const mobileInput = document.getElementById("login-mobile");
    const sendBtn = document.getElementById("mobile-send-otp-btn");
    const e164 = normalizePhone(mobileInput?.value || "");

    if (!e164) {
        alert("Please enter a valid mobile number with country code.");
        return;
    }

    try {
        sendBtn.disabled = true;
        sendBtn.innerText = "Sending...";

        await initRecaptcha(true);
        phoneConfirmationResult = await signInWithPhoneNumber(auth, e164, recaptchaVerifier);
        otpPhoneE164 = e164;

        alert("OTP sent successfully.");
    } catch (error) {
        resetRecaptcha();
        alert(formatPhoneAuthError(error, "send"));
    } finally {
        sendBtn.disabled = false;
        sendBtn.innerText = "Send OTP";
    }
}

async function handleMobileOtpVerify() {
    const otp = (document.getElementById("login-mobile-otp")?.value || "").trim();
    const verifyBtn = document.getElementById("mobile-verify-otp-btn");

    if (!phoneConfirmationResult) {
        alert("Please send OTP first.");
        return;
    }

    if (!/^\d{6}$/.test(otp)) {
        alert("Enter valid 6-digit OTP.");
        return;
    }

    try {
        verifyBtn.disabled = true;
        verifyBtn.innerText = "Verifying...";

        skipAutoRedirect = true;
        const result = await phoneConfirmationResult.confirm(otp);

        await ensureUserProfile(result.user, {
            phone: otpPhoneE164,
            email: result.user.email || `${otpPhoneE164.replace(/\D/g, "")}@mobile.anvipayz`
        });

        localStorage.setItem("anvi_last_active", Date.now());
        skipAutoRedirect = false;
        window.location.href = "home.html";
    } catch (error) {
        skipAutoRedirect = false;
        alert(formatPhoneAuthError(error, "verify"));
    } finally {
        verifyBtn.disabled = false;
        verifyBtn.innerText = "Verify & Login";
    }
}

async function initRecaptcha(forceRecreate = false) {
    const container = document.getElementById("recaptcha-container");
    if (!container) throw new Error("reCAPTCHA container not found.");

    if (forceRecreate && recaptchaVerifier) {
        try { recaptchaVerifier.clear(); } catch (_) {}
        recaptchaVerifier = null;
        recaptchaWidgetId = null;
        container.innerHTML = "";
    }

    if (recaptchaVerifier) return;

    const config = { size: "normal" };
    try {
        recaptchaVerifier = new RecaptchaVerifier(auth, "recaptcha-container", config);
    } catch (firstError) {
        // SDK signature fallback
        recaptchaVerifier = new RecaptchaVerifier("recaptcha-container", config, auth);
    }

    recaptchaWidgetId = await recaptchaVerifier.render();
}

function resetRecaptcha() {
    try {
        if (typeof window.grecaptcha !== "undefined" && recaptchaWidgetId !== null) {
            window.grecaptcha.reset(recaptchaWidgetId);
        }
    } catch (_) {}
}

function formatPhoneAuthError(error, stage) {
    const code = error?.code || "";
    const message = error?.message || String(error || "Unknown error");

    if (code === "auth/operation-not-allowed") {
        return "Phone login disabled. Firebase Console me Phone provider enable karo.";
    }
    if (code === "auth/invalid-phone-number") {
        return "Invalid mobile number. Example: +919876543210";
    }
    if (code === "auth/missing-phone-number") {
        return "Mobile number missing. Enter number and try again.";
    }
    if (code === "auth/captcha-check-failed") {
        return "reCAPTCHA failed. Captcha solve karke dobara Send OTP karo.";
    }
    if (code === "auth/invalid-app-credential") {
        return "App credential invalid. Authorized domain / Firebase setup check karo.";
    }
    if (code === "auth/quota-exceeded" || code === "auth/too-many-requests") {
        return "OTP limit hit ho gayi. Thoda wait karke retry karo.";
    }
    if (code === "auth/invalid-verification-code") {
        return "OTP galat hai. Sahi OTP enter karo.";
    }
    if (code === "auth/code-expired" || code === "auth/session-expired") {
        return "OTP expire ho gaya. Naya OTP send karo.";
    }

    return `${stage === "send" ? "OTP send failed" : "OTP verify failed"}: ${code || message}`;
}

function bindRegisterHandler() {
    const registerForm = document.getElementById("register-form");
    if (!registerForm) return;

    registerForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const name = document.getElementById("register-name").value.trim();
        const email = document.getElementById("register-email").value.trim();
        const mobileRaw = document.getElementById("register-mobile").value.trim();
        const phone = normalizePhone(mobileRaw);
        const password = document.getElementById("register-password").value;
        const referCodeInput = document.getElementById("register-refer").value.trim().toUpperCase();
        const termsCheck = document.getElementById("terms-check");
        const btn = document.getElementById("register-btn");

        if (!phone) {
            alert("Please enter a valid mobile number (example: +919876543210).");
            return;
        }

        if (localStorage.getItem("anvi_device_used")) {
            const proceed = confirm("This device already has a registered account. Continue anyway?");
            if (!proceed) return;
        }

        if (!termsCheck.checked) {
            alert("Please accept Terms & Conditions to proceed.");
            return;
        }

        const strongPassword = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
        if (!strongPassword.test(password)) {
            alert("Password too weak. Use 8+ chars with uppercase, number and special char.");
            return;
        }

        try {
            btn.innerText = "Creating Account...";
            btn.disabled = true;
            skipAutoRedirect = true;

            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            const user = userCredential.user;

            const myUniqueCode = generateReferCode();
            let referrerId = null;

            if (referCodeInput) {
                try {
                    const codeDoc = await getDoc(doc(db, "refer_codes", referCodeInput));
                    if (codeDoc.exists()) {
                        referrerId = codeDoc.data().uid || null;
                    }

                    let referrerDocSnap = null;
                    if (referrerId && referrerId !== user.uid) {
                        referrerDocSnap = await getDoc(doc(db, "users", referrerId));
                        if (!referrerDocSnap.exists()) referrerId = null;
                    } else {
                        referrerId = null;
                    }

                    if (referrerId && referrerDocSnap) {
                        const referrerData = referrerDocSnap.data();
                        const todayStr = new Date().toISOString().split("T")[0];
                        let currentDailyCount = referrerData.todayReferCount || 0;
                        if (referrerData.lastReferDate !== todayStr) currentDailyCount = 0;

                        if (currentDailyCount < 10) {
                            await updateDoc(doc(db, "users", referrerId), {
                                balance: increment(100),
                                points: increment(100),
                                totalReferrals: increment(1),
                                referIncome: increment(100),
                                todayReferCount: currentDailyCount + 1,
                                lastReferDate: todayStr
                            });
                            await addDoc(collection(db, "users", referrerId, "my_referrals"), {
                                name,
                                date: new Date().toISOString(),
                                earnings: 100
                            });
                            await addDoc(collection(db, "users", referrerId, "notifications"), {
                                title: "New Referral!",
                                message: `You earned 100 coins for referring ${name}.`,
                                type: "success",
                                read: false,
                                actionUrl: "refer.html",
                                date: new Date().toISOString()
                            });

                            await addDoc(collection(db, "users", user.uid, "notifications"), {
                                title: "Referral Applied",
                                message: `Referral code accepted. Your friend earned a referral reward.`,
                                type: "info",
                                read: false,
                                actionUrl: "refer.html",
                                date: new Date().toISOString()
                            });
                        }
                    }
                } catch (refError) {
                    console.warn("Referral lookup/update skipped:", refError?.code || refError?.message || refError);
                    referrerId = null;
                }
            }

            await setDoc(doc(db, "users", user.uid), {
                fullName: name,
                email,
                phone,
                points: 100,
                balance: 100,
                tokens: 0,
                myReferCode: myUniqueCode,
                referredBy: referrerId,
                totalReferrals: 0,
                referIncome: 0,
                taskIncome: 0,
                todayReferCount: 0,
                lastReferDate: new Date().toISOString().split("T")[0],
                createdAt: new Date().toISOString(),
                lastActive: Date.now()
            });

            try {
                await setDoc(doc(db, "refer_codes", myUniqueCode), {
                    uid: user.uid,
                    createdAt: new Date().toISOString()
                }, { merge: true });
            } catch (codeSaveError) {
                console.warn("Refer code mapping save skipped:", codeSaveError?.code || codeSaveError?.message || codeSaveError);
            }

            await addDoc(collection(db, "users", user.uid, "transactions"), {
                title: "Joining Bonus",
                description: "Welcome reward",
                amount: 100,
                type: "credit",
                date: Date.now()
            });

            await addDoc(collection(db, "users", user.uid, "notifications"), {
                title: "Welcome to AnviPayz",
                message: "You received 100 Coins as joining bonus.",
                type: "info",
                read: false,
                actionUrl: "home.html",
                date: new Date().toISOString()
            });

            localStorage.setItem("anvi_device_used", "true");
            alert("Account created successfully.");
            skipAutoRedirect = false;
            window.location.href = "home.html";
        } catch (error) {
            console.error(error);
            btn.innerText = "Create Account";
            btn.disabled = false;
            skipAutoRedirect = false;

            try { await signOut(auth); } catch (_) {}

            if (error.code === "auth/email-already-in-use") {
                alert("Email already registered. Please login.");
            } else {
                alert("Error: " + error.message);
            }
        }
    });
}

async function ensureUserProfile(user, options = {}) {
    const userRef = doc(db, "users", user.uid);
    const userSnap = await getDoc(userRef);

    if (userSnap.exists()) {
        const updates = { lastActive: Date.now() };
        if (options.phone) updates.phone = options.phone;
        await updateDoc(userRef, updates);
        return;
    }

    const myUniqueCode = generateReferCode();
    const phone = options.phone || user.phoneNumber || "";
    const email = options.email || user.email || `${phone.replace(/\D/g, "")}@mobile.anvipayz`;

    await setDoc(userRef, {
        fullName: phone ? `User ${phone.slice(-4)}` : "New User",
        email,
        phone,
        points: 100,
        balance: 100,
        tokens: 0,
        myReferCode: myUniqueCode,
        referredBy: null,
        totalReferrals: 0,
        referIncome: 0,
        taskIncome: 0,
        todayReferCount: 0,
        lastReferDate: new Date().toISOString().split("T")[0],
        createdAt: new Date().toISOString(),
        lastActive: Date.now()
    });

    try {
        await setDoc(doc(db, "refer_codes", myUniqueCode), {
            uid: user.uid,
            createdAt: new Date().toISOString()
        }, { merge: true });
    } catch (codeSaveError) {
        console.warn("Refer code mapping save skipped:", codeSaveError?.code || codeSaveError?.message || codeSaveError);
    }

    await addDoc(collection(db, "users", user.uid, "notifications"), {
        title: "Welcome to AnviPayz",
        message: "You received 100 Coins as joining bonus.",
        type: "info",
        read: false,
        actionUrl: "home.html",
        date: new Date().toISOString()
    });
}

function normalizePhone(rawInput) {
    const raw = String(rawInput || "").trim();
    if (!raw) return "";

    const digits = raw.replace(/\D/g, "");

    if (raw.startsWith("+") && digits.length >= 10 && digits.length <= 15) {
        return `+${digits}`;
    }

    if (digits.length === 10) return `+91${digits}`;
    if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;

    return "";
}

function generateReferCode() {
    return "ANVI" + Math.floor(10000 + Math.random() * 90000);
}
