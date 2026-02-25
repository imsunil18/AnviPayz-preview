import { 
    auth, db, onAuthStateChanged, doc, getDoc, updateDoc,
    signOut, collection, query, orderBy, limit, getDocs 
} from "./firebase-config.js";

/* ------------------------------
   SMART DASHBOARD CONTROLLER
   ------------------------------ */


// 🔥 Auth Gatekeeper
onAuthStateChanged(auth, async (user) => {
    if (!user) {
        const path = window.location.pathname;
        if (!path.includes("index.html") && !path.includes("register.html")) {
            window.location.href = "index.html";
        }
        return;
    }

    // 3-Day Session Check
    const lastActiveTime = localStorage.getItem('anvi_last_active');
    const currentTime = Date.now();
    const threeDays = 3 * 24 * 60 * 60 * 1000;

    if (lastActiveTime && (currentTime - parseInt(lastActiveTime) > threeDays)) {
        alert("⚠️ Session Expired. Please login again.");
        await signOut(auth);
        localStorage.removeItem('anvi_last_active');
        window.location.href = "index.html";
        return;
    }

    localStorage.setItem('anvi_last_active', currentTime);

    // Keep profile activity fresh for admin analytics counters
    try {
        await updateDoc(doc(db, "users", user.uid), { lastActive: Date.now() });
    } catch (activityErr) {
        console.warn("lastActive refresh skipped:", activityErr?.code || activityErr?.message || activityErr);
    }

    if (typeof window.__hideAnviLoader === "function") {
        window.__hideAnviLoader();
    }

    // Load data
    loadUserData(user.uid);
    loadRecentHistory(user.uid);
});


/* ------------------------------
   ⚡ SMART USER DATA LOAD
   ------------------------------ */
async function loadUserData(uid) {
    try {
        const cacheKey = "anvi_user_cache";
        const cached = localStorage.getItem(cacheKey);

        // 🔥 1. Instant UI from cache
        if (cached) {
            renderUI(JSON.parse(cached));
        }

        // 🔥 2. Background fresh fetch
        const snap = await getDoc(doc(db, "users", uid));

        if (snap.exists()) {
            const freshData = snap.data();

            // Update cache
            localStorage.setItem(cacheKey, JSON.stringify(freshData));

            renderUI(freshData);
        }

    } catch (err) {
        console.error("Dashboard Load Error:", err);
    }
}


/* ------------------------------
   UI RENDER FUNCTION
   ------------------------------ */
function renderUI(data) {

    const nameEl = document.getElementById('user-name');
    if (nameEl) {
        nameEl.innerText = data.fullName 
            ? data.fullName.split(' ')[0] 
            : "User";
    }

    // Balance update
    document.querySelectorAll('.amount').forEach(el => {
        el.innerText = data.balance ?? 0;
    });

    const referEl = document.getElementById('refer-income');
    if (referEl) referEl.innerText = data.totalReferrals ?? 0;

    const taskEl = document.getElementById('task-income');
    if (taskEl) taskEl.innerText = data.totalTasks ?? 0;

    const tokens = (data.tokens ?? 0).toFixed(2);

    const headerToken = document.getElementById('header-token-count');
    if (headerToken) headerToken.innerText = tokens;

    const mobileToken = document.getElementById('mobile-token-count');
    if (mobileToken) mobileToken.innerText = tokens;
}


/* ------------------------------
   RECENT HISTORY LOAD
   ------------------------------ */
async function loadRecentHistory(uid) {
    const container = document.getElementById('recent-history');
    if (!container) return;

    try {
        const q = query(
            collection(db, "users", uid, "transactions"),
            orderBy("date", "desc"),
            limit(3)
        );

        const snapshot = await getDocs(q);

        if (snapshot.empty) {
            container.innerHTML = `
                <div style="padding:20px; text-align:center; color:#999;">
                    No history yet
                </div>`;
            return;
        }

        let html = "";

        snapshot.forEach(docSnap => {
            const item = docSnap.data();
            const isCredit = item.type === "credit";
            const color = isCredit ? "#10b981" : "#ef4444";
            const sign = isCredit ? "+" : "-";
            const dateStr = new Date(item.date).toLocaleDateString();

            html += `
            <div class="list-item" style="display:flex;align-items:center;justify-content:space-between;padding:12px;border-bottom:1px solid var(--border);">
                <div style="display:flex;align-items:center;gap:12px;">
                    <div class="list-icon" style="background:${isCredit ? '#d1fae5' : '#fee2e2'};color:${color};width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;">
                        <i class="${isCredit ? 'ri-arrow-down-line' : 'ri-arrow-up-line'}"></i>
                    </div>
                    <div>
                        <div class="list-title" style="font-weight:600;font-size:0.95rem;">
                            ${item.title}
                        </div>
                        <div class="list-sub" style="font-size:0.8rem;color:var(--text-muted);">
                            ${item.description}
                        </div>
                    </div>
                </div>
                <div style="text-align:right;">
                    <div class="list-amount" style="color:${color};font-weight:700;">
                        ${sign}${item.amount}
                    </div>
                    <div style="font-size:0.75rem;color:var(--text-muted);">
                        ${dateStr}
                    </div>
                </div>
            </div>`;
        });

        html += `
        <div style="text-align:center;padding:15px 0;">
            <a href="wallet.html" 
               style="color:var(--primary);font-size:0.9rem;text-decoration:none;font-weight:600;">
               View All Transactions
            </a>
        </div>`;

        container.innerHTML = html;

    } catch (err) {
        console.error("History Error:", err);
    }
}


/* ------------------------------
   LOGOUT FIX
   ------------------------------ */
const logoutBtn = document.querySelector('a[href="index.html"]');
if (logoutBtn) {
    logoutBtn.addEventListener("click", async (e) => {
        e.preventDefault();

        if (confirm("Are you sure you want to logout?")) {
            localStorage.removeItem("anvi_last_active");
            localStorage.removeItem("anvi_user_cache"); // 🔥 important
            await signOut(auth);
            window.location.href = "index.html";
        }
    });
}

