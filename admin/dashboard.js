import {
    auth,
    db,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    doc,
    getDoc,
    updateDoc,
    collection,
    addDoc,
    deleteDoc,
    onSnapshot,
    getDocs,
    getDocsFromServer,
    query,
    orderBy,
    limit,
    serverTimestamp,
    increment,
    writeBatch
} from "./admin-config.js";

const state = {
    users: [],
    tasks: [],
    activity: [],
    joinAlerts: [],
    leaderboardMode: "refer",
    userSort: "newest",
    userSearch: "",
    initialized: false,
    firstUsersSnapshot: true,
    knownUserIds: new Set(),
    unsubs: [],
    clockTimer: null,
    liveRefreshTimer: null,
    cacheWarned: false,
    usersSnapshotFromCache: false,
    hasServerUsersSnapshot: false,
    lastUsersSyncKey: "",
    joinBackfillInProgress: false,
    usersServerPollTimer: null,
    usersServerPollWarned: false
};

const refs = {
    authScreen: document.getElementById("authScreen"),
    appInterface: document.getElementById("appInterface"),
    notifSound: document.getElementById("notifSound"),
    toastBox: document.getElementById("toast-box"),
    pageTitle: document.getElementById("pageTitle"),
    headerTime: document.getElementById("headerTime"),
    liveChip: document.getElementById("liveChip"),
    themeToggle: document.getElementById("themeToggle"),
    sidebar: document.getElementById("sidebar"),
    sidebarOverlay: document.getElementById("sidebarOverlay"),
    userTableBody: document.getElementById("userTableBody"),
    taskTableBody: document.getElementById("taskTableBody"),
    miniFeed: document.getElementById("miniFeed"),
    fullFeed: document.getElementById("fullFeed"),
    joinAlerts: document.getElementById("joinAlerts"),
    leaderboardTopCards: document.getElementById("leaderboardTopCards"),
    leaderboardTableBody: document.getElementById("leaderboardTableBody"),
    leaderboardValueHeader: document.getElementById("leaderboardValueHeader"),
    statUsers: document.getElementById("statUsers"),
    statBalance: document.getElementById("statBalance"),
    statTasks: document.getElementById("statTasks"),
    statVisits24: document.getElementById("statVisits24"),
    statJoins30: document.getElementById("statJoins30"),
    statReferralJoins30: document.getElementById("statReferralJoins30"),
    topPointsUser: document.getElementById("topPointsUser"),
    topReferralUser: document.getElementById("topReferralUser")
};

const ADMIN_DASHBOARD_BUILD = "2026-02-14-live-9";
console.info("[Admin Dashboard Build]", ADMIN_DASHBOARD_BUILD);

initTheme();
bindStaticEvents();

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        cleanupRealtime();
        refs.authScreen.classList.remove("hidden");
        refs.appInterface.classList.add("hidden");
        return;
    }

    const adminAllowed = await isAdmin(user);
    if (!adminAllowed) {
        await signOut(auth);
        showToast("Access denied", "error");
        return;
    }

    refs.authScreen.classList.add("hidden");
    refs.appInterface.classList.remove("hidden");

    if (!state.initialized) {
        initDashboard();
        state.initialized = true;
        showToast("Admin dashboard live", "success");
    }
});

async function isAdmin(user) {
    try {
        const adminDoc = await getDoc(doc(db, "admins", user.uid));
        return adminDoc.exists();
    } catch (error) {
        console.error("Admin check failed", error);
        return false;
    }
}

function initDashboard() {
    startHeaderClock();
    startLiveRefreshTicker();
    initUsersListener();
    startUsersServerPolling();
    initTasksListener();
    initActivityListener();
    switchTab("overview");
}

function cleanupRealtime() {
    state.unsubs.forEach((unsub) => {
        if (typeof unsub === "function") unsub();
    });
    state.unsubs = [];
    state.initialized = false;
    state.firstUsersSnapshot = true;
    state.knownUserIds = new Set();
    state.usersSnapshotFromCache = false;
    state.hasServerUsersSnapshot = false;
    state.lastUsersSyncKey = "";
    state.joinBackfillInProgress = false;

    if (state.clockTimer) {
        clearInterval(state.clockTimer);
        state.clockTimer = null;
    }

    if (state.liveRefreshTimer) {
        clearInterval(state.liveRefreshTimer);
        state.liveRefreshTimer = null;
    }

    if (state.usersServerPollTimer) {
        clearInterval(state.usersServerPollTimer);
        state.usersServerPollTimer = null;
    }
}

function initUsersListener() {
    const unsub = onSnapshot(
        collection(db, "users"),
        { includeMetadataChanges: true },
        (snapshot) => {
            const fromCache = snapshot.metadata?.fromCache === true;
            state.usersSnapshotFromCache = fromCache;
            if (!fromCache) state.hasServerUsersSnapshot = true;
            setLiveStatus(fromCache);

            const users = snapshot.docs.map((snap) => normalizeUser(snap.id, snap.data()));
            applyUsers(users, { fromCache, fromRealtime: true });
        },
        (error) => {
            console.error("Users listener failed", error);
            setLiveStatus(true, "Read Error");
            showToast("Users data read failed. Check Firestore rules.", "error");
        }
    );

    state.unsubs.push(unsub);
}

function startUsersServerPolling() {
    // Keep a forced server sync so dashboard never stays on stale cache.
    syncUsersFromServer();
    state.usersServerPollTimer = setInterval(syncUsersFromServer, 15000);
}

async function syncUsersFromServer() {
    try {
        const snapshot = await getDocsFromServer(collection(db, "users"));
        const users = snapshot.docs.map((snap) => normalizeUser(snap.id, snap.data()));

        applyUsers(users, { fromServer: true });
        state.usersSnapshotFromCache = false;
        state.hasServerUsersSnapshot = true;
        setLiveStatus(false);
        state.usersServerPollWarned = false;
    } catch (error) {
        console.warn("Users server poll failed", error?.code || error?.message || error);

        // Soft fallback: keep best available data if server call is delayed.
        try {
            const fallbackSnapshot = await getDocs(collection(db, "users"));
            const fallbackUsers = fallbackSnapshot.docs.map((snap) => normalizeUser(snap.id, snap.data()));
            applyUsers(fallbackUsers, { fromCache: true, fromFallback: true });
        } catch (fallbackError) {
            console.warn("Users fallback read failed", fallbackError?.code || fallbackError?.message || fallbackError);
        }

        if (!state.usersServerPollWarned) {
            showToast("Server sync delayed. Retrying...", "warning");
            state.usersServerPollWarned = true;
        }
    }
}

function applyUsers(users, source = {}) {
    const { fromServer = false, fromCache = false } = source;

    if (!Array.isArray(users)) return;
    if (!fromServer && users.length === 0 && state.users.length > 0) return;

    if (fromCache && state.hasServerUsersSnapshot && users.length + 5 < state.users.length) {
        // Ignore stale/partial cache snapshot if we already had a better server dataset.
        return;
    }

    users.sort((a, b) => b.effectiveJoinTime - a.effectiveJoinTime);

    const userById = new Map(users.map((u) => [u.id, u]));
    const userByReferCode = new Map();

    users.forEach((u) => {
        const code = String(u.myReferCode || "").trim().toUpperCase();
        if (code) userByReferCode.set(code, u);
    });

    users.forEach((u) => {
        const referredRaw = String(u.referredBy || "").trim();
        const referredCode = referredRaw.toUpperCase();
        const refUser = userById.get(referredRaw) || userByReferCode.get(referredCode);

        if (refUser && refUser.id !== u.id) {
            u.referredByName = refUser.fullName || refUser.email || "Unknown";
            u.referredByEmail = refUser.email || "";
        } else if (referredRaw) {
            u.referredByName = shortenId(referredRaw);
            u.referredByEmail = "";
        }

        u.joinType = referredRaw ? "referral" : "direct";
    });

    if (fromServer) {
        const missingJoinUsers = users.filter((u) => !u.joinedTime);
        const missingJoinTime = missingJoinUsers.length;
        const syncKey = `${users.length}|${missingJoinTime}|${users[0]?.effectiveJoinTime || 0}`;
        if (syncKey !== state.lastUsersSyncKey) {
            state.lastUsersSyncKey = syncKey;
            const latestByActive = [...users].sort((a, b) => b.activeTime - a.activeTime)[0];
            const missingIds = missingJoinUsers.slice(0, 5).map((u) => u.id).join(", ") || "-";
            console.info(
                `[Admin Users Sync] total=${users.length} missingJoinTime=${missingJoinTime} newestJoin=${formatDateTime(users[0]?.effectiveJoinTime || 0)} newestActive=${formatDateTime(latestByActive?.activeTime || 0)} newestUserId=${users[0]?.id || "-"} missingJoinIds=${missingIds}`
            );
        }

        const backfillCandidates = missingJoinUsers.filter((u) => u.activeTime > 0).slice(0, 50);
        if (backfillCandidates.length) {
            void backfillMissingJoinTimes(backfillCandidates);
        }
    }

    detectNewUsers(users);

    state.users = users;
    updateUserStats();
    renderUsers();
    renderLeaderboards();
    renderUserQuickStats();
    renderJoinAlerts();
}

async function backfillMissingJoinTimes(candidates) {
    if (state.joinBackfillInProgress || !candidates.length) return;
    state.joinBackfillInProgress = true;

    try {
        const batch = writeBatch(db);
        let updateCount = 0;

        for (const user of candidates) {
            const inferredMs = await inferJoinTimeFromUserData(user);
            if (!inferredMs) continue;

            batch.update(doc(db, "users", user.id), {
                createdAt: new Date(inferredMs).toISOString()
            });
            updateCount += 1;
        }

        if (!updateCount) return;

        await batch.commit();
        showToast(`Join date auto-fixed for ${updateCount} users`, "success");
    } catch (error) {
        console.warn("Join backfill failed", error?.code || error?.message || error);
    } finally {
        state.joinBackfillInProgress = false;
    }
}

async function inferJoinTimeFromUserData(user) {
    let inferred = toNumber(user.activeTime, 0);

    // Earliest wallet transaction is usually "Joining Bonus" and gives stable join timestamp.
    try {
        const txQuery = query(
            collection(db, "users", user.id, "transactions"),
            orderBy("date", "asc"),
            limit(1)
        );
        const txSnap = await getDocsFromServer(txQuery);
        if (!txSnap.empty) {
            const tx = txSnap.docs[0].data();
            const txMs = toMillis(tx.date) || toMillis(tx.timestamp);
            inferred = chooseEarlierPositive(inferred, txMs);
        }
    } catch (error) {
        console.warn("Join infer transactions failed", user.id, error?.code || error?.message || error);
    }

    // Fallback to first notification date if transaction history is missing.
    try {
        const notiQuery = query(
            collection(db, "users", user.id, "notifications"),
            orderBy("date", "asc"),
            limit(1)
        );
        const notiSnap = await getDocsFromServer(notiQuery);
        if (!notiSnap.empty) {
            const noti = notiSnap.docs[0].data();
            const notiMs = toMillis(noti.date);
            inferred = chooseEarlierPositive(inferred, notiMs);
        }
    } catch (error) {
        console.warn("Join infer notifications failed", user.id, error?.code || error?.message || error);
    }

    return inferred > 0 ? inferred : 0;
}

function initTasksListener() {
    const unsub = onSnapshot(
        collection(db, "all_tasks"),
        (snapshot) => {
            const tasks = snapshot.docs.map((snap) => normalizeTask(snap.id, snap.data()));
            tasks.sort((a, b) => b.createdTime - a.createdTime);

            state.tasks = tasks;
            const activeTasks = tasks.filter((task) => task.status === "active").length;

            setText(refs.statTasks, formatNumber(activeTasks));
            renderTasks();
        },
        (error) => {
            console.error("Tasks listener failed", error);
            showToast("Tasks read failed. Check Firestore rules.", "error");
        }
    );

    state.unsubs.push(unsub);
}

function initActivityListener() {
    const activityQuery = query(collection(db, "activity_log"), orderBy("timestamp", "desc"), limit(60));
    const unsub = onSnapshot(
        activityQuery,
        (snapshot) => {
            state.activity = snapshot.docs.map((snap) => {
                const data = snap.data();
                return {
                    id: snap.id,
                    message: data.message || "",
                    type: data.type || "admin",
                    time: toMillis(data.timestamp)
                };
            });

            renderActivity();
        },
        (error) => {
            console.error("Activity listener failed", error);
            showToast("Activity read failed. Check Firestore indexes/rules.", "error");
        }
    );

    state.unsubs.push(unsub);
}

function detectNewUsers(users) {
    const currentIds = new Set(users.map((u) => u.id));

    if (!state.firstUsersSnapshot) {
        users.forEach((user) => {
            if (!state.knownUserIds.has(user.id)) {
                const source = describeJoinSource(user);
                playNotificationSound();
                showToast(`New user: ${user.fullName} (${user.email}) | ${source}`, "success");

                state.joinAlerts.unshift({
                    userName: user.fullName,
                    userEmail: user.email,
                    source,
                    time: user.effectiveJoinTime || user.activeTime || Date.now()
                });
            }
        });
    } else {
        state.joinAlerts = users.slice(0, 12).map((u) => ({
            userName: u.fullName,
            userEmail: u.email,
            source: describeJoinSource(u),
            time: u.effectiveJoinTime || u.activeTime || Date.now()
        }));
    }

    state.knownUserIds = currentIds;
    state.firstUsersSnapshot = false;
    state.joinAlerts = state.joinAlerts.slice(0, 20);
}

function updateUserStats() {
    const now = Date.now();
    const last24hCutoff = now - 24 * 60 * 60 * 1000;
    const last30DaysCutoff = now - 30 * 24 * 60 * 60 * 1000;
    const totalUsers = state.users.length;
    const totalPoints = state.users.reduce((sum, user) => sum + user.balance, 0);
    const visits24h = state.users.filter((user) => user.activeTime >= last24hCutoff).length;
    const joins30d = state.users.filter((user) => user.effectiveJoinTime >= last30DaysCutoff).length;
    const referralJoins30d = state.users.filter((user) => user.effectiveJoinTime >= last30DaysCutoff && user.joinType === "referral").length;

    setText(refs.statUsers, formatNumber(totalUsers));
    setText(refs.statBalance, formatNumber(totalPoints));
    setText(refs.statVisits24, formatNumber(visits24h));
    setText(refs.statJoins30, formatNumber(joins30d));
    setText(refs.statReferralJoins30, formatNumber(referralJoins30d));
}

function renderUsers() {
    if (!refs.userTableBody) return;

    let list = [...state.users];
    const keyword = state.userSearch.trim().toLowerCase();

    if (keyword) {
        list = list.filter((u) =>
            (u.fullName || "").toLowerCase().includes(keyword) ||
            (u.email || "").toLowerCase().includes(keyword) ||
            (u.phone || "").toLowerCase().includes(keyword)
        );
    }

    if (state.userSort === "points") {
        list.sort((a, b) => b.balance - a.balance);
    } else {
        list.sort((a, b) => b.effectiveJoinTime - a.effectiveJoinTime);
    }

    refs.userTableBody.innerHTML = list.map((u) => {
        const joinBadge = u.joinType === "referral"
            ? `<span class="badge badge-referral">Referral</span>`
            : `<span class="badge badge-direct">Direct</span>`;

        const joinHint = u.joinType === "referral"
            ? `<div class="user-sub">${escapeHtml(u.referredByName || "Unknown referrer")}${u.referredByEmail ? ` (${escapeHtml(u.referredByEmail)})` : ""}</div>`
            : `<div class="user-sub">Direct registration</div>`;

        return `
            <tr>
                <td data-label="User">
                    <div class="user-title">${escapeHtml(u.fullName)}</div>
                    <div class="user-sub">${escapeHtml(u.email)}</div>
                </td>
                <td data-label="Mobile">${escapeHtml(u.phone || "-")}</td>
                <td data-label="Points">${formatNumber(u.balance)}</td>
                <td data-label="Referrals">${formatNumber(u.totalReferrals)}</td>
                <td data-label="Join Type">${joinBadge}${joinHint}</td>
                <td data-label="Last Active">
                    <span class="relative-time" data-time-ms="${toNumber(u.activeTime, 0)}">${escapeHtml(formatRelativeTime(u.activeTime))}</span>
                </td>
                <td data-label="Joined">${escapeHtml(formatDateTime(u.effectiveJoinTime))}</td>
                <td data-label="Action">
                    <div class="actions">
                        <button class="icon-btn" data-user-gift="${u.id}" title="Send Gift"><i class="ri-gift-line"></i></button>
                        <button class="icon-btn delete" data-user-delete="${u.id}" title="Delete User"><i class="ri-delete-bin-line"></i></button>
                    </div>
                </td>
            </tr>
        `;
    }).join("");

    if (!list.length) {
        refs.userTableBody.innerHTML = `<tr><td class="table-empty" colspan="8">No users found.</td></tr>`;
    }
}

function renderTasks() {
    if (!refs.taskTableBody) return;

    refs.taskTableBody.innerHTML = state.tasks.map((task) => {
        return `
            <tr>
                <td data-label="Title">${escapeHtml(task.title)}</td>
                <td data-label="Type">${escapeHtml(capitalize(task.taskType || "general"))}</td>
                <td data-label="Reward">${formatNumber(task.rewardPoints)}</td>
                <td data-label="Status">${escapeHtml(capitalize(task.status))}</td>
                <td data-label="Created">${escapeHtml(formatDateTime(task.createdTime))}</td>
                <td data-label="Action">
                    <button class="icon-btn delete" data-task-delete="${task.id}" title="Delete Task">
                        <i class="ri-delete-bin-line"></i>
                    </button>
                </td>
            </tr>
        `;
    }).join("");

    if (!state.tasks.length) {
        refs.taskTableBody.innerHTML = `<tr><td class="table-empty" colspan="6">No tasks created yet.</td></tr>`;
    }
}

function renderLeaderboards() {
    const list = [...state.users];
    const isReferralMode = state.leaderboardMode === "refer";

    list.sort((a, b) => {
        return isReferralMode
            ? b.totalReferrals - a.totalReferrals
            : b.balance - a.balance;
    });

    renderLeaderboardTop(list, isReferralMode);
    renderLeaderboardTable(list, isReferralMode);
}

function renderLeaderboardTop(sortedList, isReferralMode) {
    if (!refs.leaderboardTopCards) return;

    const labels = ["#1 Leader", "#2 Rising", "#3 Challenger"];
    const colors = ["#f59e0b", "#0ea5e9", "#10b981"];

    refs.leaderboardTopCards.innerHTML = labels.map((label, index) => {
        const user = sortedList[index];
        const value = user
            ? isReferralMode ? user.totalReferrals : user.balance
            : 0;

        return `
            <article class="stat-card" style="border-color:${colors[index]}33;">
                <div class="stat-top" style="color:${colors[index]}">
                    <span>${label}</span>
                    <i class="ri-award-line" style="color:${colors[index]}"></i>
                </div>
                <div class="stat-val" style="font-size:1.3rem; margin-top:10px;">${escapeHtml(user ? user.fullName : "No Data")}</div>
                <div class="user-sub" style="margin-top:8px;">${formatNumber(value)} ${isReferralMode ? "referrals" : "points"}</div>
            </article>
        `;
    }).join("");
}

function renderLeaderboardTable(sortedList, isReferralMode) {
    if (!refs.leaderboardTableBody || !refs.leaderboardValueHeader) return;

    refs.leaderboardValueHeader.textContent = isReferralMode ? "Referrals" : "Points";
    refs.leaderboardTableBody.innerHTML = sortedList.slice(0, 100).map((user, index) => {
        const value = isReferralMode ? user.totalReferrals : user.balance;

        return `
            <tr>
                <td data-label="Rank">#${index + 1}</td>
                <td data-label="User">${escapeHtml(user.fullName)}</td>
                <td data-label="Email">${escapeHtml(user.email)}</td>
                <td data-label="${isReferralMode ? "Referrals" : "Points"}">${formatNumber(value)}</td>
            </tr>
        `;
    }).join("");

    if (!sortedList.length) {
        refs.leaderboardTableBody.innerHTML = `<tr><td class="table-empty" colspan="4">No users available.</td></tr>`;
    }
}

function renderUserQuickStats() {
    const byPoints = [...state.users].sort((a, b) => b.balance - a.balance)[0];
    const byRefs = [...state.users].sort((a, b) => b.totalReferrals - a.totalReferrals)[0];

    refs.topPointsUser.textContent = byPoints
        ? `${byPoints.fullName} (${formatNumber(byPoints.balance)})`
        : "-";

    refs.topReferralUser.textContent = byRefs
        ? `${byRefs.fullName} (${formatNumber(byRefs.totalReferrals)})`
        : "-";
}

function renderActivity() {
    if (!refs.miniFeed || !refs.fullFeed) return;

    const miniHtml = state.activity.slice(0, 10).map((item) => renderFeedItem(item)).join("");
    const fullHtml = state.activity.map((item) => renderFeedItem(item)).join("");

    refs.miniFeed.innerHTML = miniHtml || `<div class="feed-item"><div class="feed-meta">No logs yet.</div></div>`;
    refs.fullFeed.innerHTML = fullHtml || `<div class="feed-item"><div class="feed-meta">No logs yet.</div></div>`;
}

function renderJoinAlerts() {
    if (!refs.joinAlerts) return;

    if (!state.joinAlerts.length) {
        refs.joinAlerts.innerHTML = `<div class="feed-item"><div class="feed-meta">No new joins yet.</div></div>`;
        return;
    }

    refs.joinAlerts.innerHTML = state.joinAlerts.map((entry) => {
        return `
            <div class="feed-item">
                <div class="feed-title">${escapeHtml(entry.userName)} joined</div>
                <div class="feed-meta">${escapeHtml(entry.userEmail || "No email")} | ${escapeHtml(entry.source)}</div>
                <div class="feed-meta">${escapeHtml(formatDateTime(entry.time))}</div>
            </div>
        `;
    }).join("");
}

function bindStaticEvents() {
    const loginForm = document.getElementById("loginForm");
    const logoutBtn = document.getElementById("logoutBtn");
    const mobileToggle = document.getElementById("mobileToggle");
    const themeToggle = refs.themeToggle;
    const openTaskModalBtn = document.getElementById("openTaskModalBtn");
    const openGiftAllBtn = document.getElementById("openGiftAllBtn");
    const userSearch = document.getElementById("userSearch");
    const taskForm = document.getElementById("taskForm");
    const giftForm = document.getElementById("giftForm");
    const giftAllForm = document.getElementById("giftAllForm");

    loginForm?.addEventListener("submit", handleLogin);
    logoutBtn?.addEventListener("click", () => signOut(auth));
    themeToggle?.addEventListener("click", toggleTheme);

    document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll("#leaderboardMode .segmented-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            state.leaderboardMode = btn.dataset.mode || "refer";
            document.querySelectorAll("#leaderboardMode .segmented-btn").forEach((x) => x.classList.remove("active"));
            btn.classList.add("active");
            renderLeaderboards();
        });
    });

    document.querySelectorAll("#userSortMode .segmented-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            state.userSort = btn.dataset.sort || "newest";
            document.querySelectorAll("#userSortMode .segmented-btn").forEach((x) => x.classList.remove("active"));
            btn.classList.add("active");
            renderUsers();
        });
    });

    userSearch?.addEventListener("input", (event) => {
        state.userSearch = event.target.value || "";
        renderUsers();
    });

    mobileToggle?.addEventListener("click", () => {
        refs.sidebar.classList.toggle("open");
        refs.sidebarOverlay.classList.toggle("active");
    });

    refs.sidebarOverlay?.addEventListener("click", closeSidebar);

    openTaskModalBtn?.addEventListener("click", () => openModal("taskModal"));
    openGiftAllBtn?.addEventListener("click", () => openModal("giftAllModal"));

    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
        btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });

    taskForm?.addEventListener("submit", handleTaskCreate);
    giftForm?.addEventListener("submit", handleGiftUser);
    giftAllForm?.addEventListener("submit", handleGiftAll);

    refs.userTableBody?.addEventListener("click", handleUserTableActions);
    refs.taskTableBody?.addEventListener("click", handleTaskTableActions);
}

async function handleLogin(event) {
    event.preventDefault();

    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;

    try {
        await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
        console.error(error);
        showToast("Invalid credentials", "error");
    }
}

async function handleTaskCreate(event) {
    event.preventDefault();

    const title = document.getElementById("tTitle").value.trim();
    const link = document.getElementById("tLink").value.trim();
    const description = document.getElementById("tDesc").value.trim();
    const rewardPoints = Number(document.getElementById("tPoints").value || 0);
    const taskType = document.getElementById("tType").value;
    const notifyUsers = document.getElementById("tNotifyUsers").checked;

    if (!title || !link || rewardPoints <= 0) {
        showToast("Task details are invalid", "error");
        return;
    }

    try {
        const taskRef = await addDoc(collection(db, "all_tasks"), {
            title,
            link,
            description,
            rewardPoints,
            taskType,
            status: "active",
            createdAt: serverTimestamp()
        });

        await addActivityLog(`Task added: ${title}`);

        if (notifyUsers) {
            const sentCount = await notifyAllUsersAboutTask(taskRef.id, title, rewardPoints);
            await addActivityLog(`Task alert sent to ${sentCount} users`);
            showToast(`Task created and alert sent to ${sentCount} users`, "success");
        } else {
            showToast("Task created", "success");
        }

        closeModal("taskModal");
        event.target.reset();
    } catch (error) {
        console.error(error);
        showToast("Failed to create task", "error");
    }
}

async function handleGiftUser(event) {
    event.preventDefault();

    const uid = document.getElementById("giftUserId").value;
    const title = document.getElementById("giftTitle").value.trim();
    const points = Number(document.getElementById("giftPoints").value || 0);

    if (!uid || points <= 0) {
        showToast("Gift details are invalid", "error");
        return;
    }

    try {
        await updateDoc(doc(db, "users", uid), {
            balance: increment(points),
            points: increment(points)
        });

        await addDoc(collection(db, "users", uid, "notifications"), {
            title: `Gift: ${title}`,
            message: `You received ${points} points from admin.`,
            type: "gift",
            read: false,
            date: new Date().toISOString()
        });

        await addActivityLog(`Gift sent: ${points} points`);

        closeModal("giftModal");
        event.target.reset();
        showToast("Gift sent", "success");
    } catch (error) {
        console.error(error);
        showToast("Gift failed", "error");
    }
}

async function handleGiftAll(event) {
    event.preventDefault();

    const title = document.getElementById("giftAllTitle").value.trim();
    const message = document.getElementById("giftAllMsg").value.trim();
    const points = Number(document.getElementById("giftAllPoints").value || 0);

    if (!state.users.length || points <= 0 || !title || !message) {
        showToast("Gift all form is invalid", "error");
        return;
    }

    if (!window.confirm(`Send ${points} points to ${state.users.length} users?`)) {
        return;
    }

    try {
        const chunks = chunkArray(state.users, 200);

        for (const chunk of chunks) {
            const batch = writeBatch(db);

            chunk.forEach((user) => {
                batch.update(doc(db, "users", user.id), {
                    balance: increment(points),
                    points: increment(points)
                });

                const notiRef = doc(collection(db, "users", user.id, "notifications"));
                batch.set(notiRef, {
                    title: `Gift: ${title}`,
                    message,
                    type: "gift",
                    read: false,
                    date: new Date().toISOString()
                });
            });

            await batch.commit();
        }

        await addActivityLog(`Gift all sent: ${points} points to ${state.users.length} users`);

        closeModal("giftAllModal");
        event.target.reset();
        showToast("Gift sent to all users", "success");
    } catch (error) {
        console.error(error);
        showToast("Failed to send gift to all", "error");
    }
}

async function handleUserTableActions(event) {
    const giftBtn = event.target.closest("[data-user-gift]");
    const deleteBtn = event.target.closest("[data-user-delete]");

    if (giftBtn) {
        document.getElementById("giftUserId").value = giftBtn.dataset.userGift;
        openModal("giftModal");
        return;
    }

    if (deleteBtn) {
        const userId = deleteBtn.dataset.userDelete;
        if (!window.confirm("Delete this user document?")) return;

        try {
            await deleteDoc(doc(db, "users", userId));
            await addActivityLog(`User document deleted: ${userId}`);
            showToast("User deleted", "warning");
        } catch (error) {
            console.error(error);
            showToast("User delete failed", "error");
        }
    }
}

async function handleTaskTableActions(event) {
    const deleteBtn = event.target.closest("[data-task-delete]");
    if (!deleteBtn) return;

    const taskId = deleteBtn.dataset.taskDelete;
    if (!window.confirm("Delete this task?")) return;

    try {
        await deleteDoc(doc(db, "all_tasks", taskId));
        await addActivityLog(`Task deleted: ${taskId}`);
        showToast("Task deleted", "warning");
    } catch (error) {
        console.error(error);
        showToast("Task delete failed", "error");
    }
}

async function notifyAllUsersAboutTask(taskId, title, rewardPoints) {
    if (!state.users.length) return 0;

    let count = 0;
    const chunks = chunkArray(state.users, 400);

    for (const chunk of chunks) {
        const batch = writeBatch(db);

        chunk.forEach((user) => {
            const notiRef = doc(collection(db, "users", user.id, "notifications"));
            batch.set(notiRef, {
                title: "New Task Available",
                message: `${title} is live now. Reward: ${rewardPoints} points.`,
                type: "task",
                taskId,
                read: false,
                date: new Date().toISOString()
            });
            count += 1;
        });

        await batch.commit();
    }

    return count;
}

async function addActivityLog(message) {
    try {
        await addDoc(collection(db, "activity_log"), {
            message,
            type: "admin",
            timestamp: serverTimestamp()
        });
    } catch (error) {
        console.error("Activity log failed", error);
    }
}

function switchTab(tabId) {
    document.querySelectorAll(".section").forEach((section) => {
        if (section.id === tabId) {
            section.classList.remove("hidden");
            section.classList.add("active");
        } else {
            section.classList.add("hidden");
            section.classList.remove("active");
        }
    });

    document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === tabId);
    });

    refs.pageTitle.textContent = capitalize(tabId);
    updateLiveTimeViews();
    closeSidebar();
}

function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add("active");
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove("active");
}

function closeSidebar() {
    refs.sidebar?.classList.remove("open");
    refs.sidebarOverlay?.classList.remove("active");
}

function startHeaderClock() {
    if (!refs.headerTime) return;

    const update = () => {
        refs.headerTime.textContent = new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
        });
    };

    update();
    state.clockTimer = setInterval(update, 1000);
}

function startLiveRefreshTicker() {
    updateLiveTimeViews();
    state.liveRefreshTimer = setInterval(updateLiveTimeViews, 60 * 1000);
}

function updateLiveTimeViews() {
    updateUserStats();
    refreshRelativeTimeNodes();
}

function refreshRelativeTimeNodes() {
    document.querySelectorAll(".relative-time[data-time-ms]").forEach((el) => {
        const ms = Number(el.getAttribute("data-time-ms") || 0);
        el.textContent = formatRelativeTime(ms);
    });
}

function showToast(message, type = "success") {
    if (!refs.toastBox) return;

    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    refs.toastBox.appendChild(toast);

    setTimeout(() => {
        toast.remove();
    }, 3500);
}

function playNotificationSound() {
    refs.notifSound?.play().catch(() => {});
}

function setLiveStatus(isCacheMode, label) {
    if (!refs.liveChip) return;

    if (label) {
        refs.liveChip.innerHTML = `<i class="ri-alert-line"></i> ${label}`;
        refs.liveChip.style.background = "rgba(220, 38, 38, 0.12)";
        refs.liveChip.style.color = "#ef4444";
        refs.liveChip.style.borderColor = "rgba(220, 38, 38, 0.22)";
        return;
    }

    if (isCacheMode) {
        refs.liveChip.innerHTML = `<i class="ri-wifi-off-line"></i> Cache`;
        refs.liveChip.style.background = "rgba(217, 119, 6, 0.14)";
        refs.liveChip.style.color = "#d97706";
        refs.liveChip.style.borderColor = "rgba(217, 119, 6, 0.22)";

        if (!state.cacheWarned) {
            showToast("Realtime server sync off. Showing cached data.", "warning");
            state.cacheWarned = true;
        }
    } else {
        refs.liveChip.innerHTML = `<i class="ri-radar-line"></i> Live`;
        refs.liveChip.style.background = "rgba(5, 150, 105, 0.12)";
        refs.liveChip.style.color = "var(--success)";
        refs.liveChip.style.borderColor = "rgba(5, 150, 105, 0.2)";
        state.cacheWarned = false;
    }
}

function normalizeUser(id, data) {
    const joinedTime = resolveTimestamp(data, [
        "createdAt",
        "created_at",
        "created_on",
        "createdOn",
        "createdDate",
        "created",
        "joinedAt",
        "joined_at",
        "joined_on",
        "joinDate",
        "joinTime",
        "registeredAt",
        "registered_at",
        "registerAt",
        "registerDate",
        "registrationDate",
        "date",
        "timestamp"
    ]);

    const activeTime = resolveTimestamp(data, [
        "lastActive",
        "last_active",
        "lastSeen",
        "last_seen",
        "lastLoginAt",
        "lastVisit",
        "last_visit",
        "updatedAt",
        "updated_at",
        "activityAt",
        "timestamp"
    ]);

    return {
        id,
        fullName: String(data.fullName || "User"),
        email: String(data.email || "No email"),
        phone: String(data.phone || data.mobile || data.phoneNumber || "-"),
        myReferCode: String(data.myReferCode || ""),
        balance: toNumber(data.balance, data.points, 0),
        totalReferrals: toNumber(data.totalReferrals, 0),
        joinedTime,
        activeTime,
        effectiveJoinTime: joinedTime || activeTime || 0,
        referredBy: data.referredBy || "",
        referredByName: "",
        referredByEmail: ""
    };
}

function normalizeTask(id, data) {
    return {
        id,
        title: String(data.title || "Untitled Task"),
        taskType: String(data.taskType || "general"),
        rewardPoints: toNumber(data.rewardPoints, data.points, 0),
        status: String(data.status || "active"),
        createdTime: resolveTimestamp(data, ["createdAt", "date", "timestamp", "updatedAt"])
    };
}

function toNumber(...values) {
    for (const value of values) {
        const number = Number(value);
        if (Number.isFinite(number)) return number;
    }
    return 0;
}

function toMillis(value) {
    if (!value) return 0;

    if (typeof value === "number") {
        if (value > 100_000_000_000) return value;
        return value * 1000;
    }

    if (typeof value === "string") {
        const numeric = Number(value.trim());
        if (Number.isFinite(numeric) && numeric > 0) {
            return numeric > 100_000_000_000 ? numeric : numeric * 1000;
        }

        const parsed = Date.parse(value);
        if (!Number.isNaN(parsed)) return parsed;
        return parseFlexibleDate(value);
    }

    if (typeof value.toMillis === "function") {
        return value.toMillis();
    }

    if (typeof value.seconds === "number") {
        return value.seconds * 1000;
    }

    if (typeof value._seconds === "number") {
        return value._seconds * 1000;
    }

    return 0;
}

function parseFlexibleDate(value) {
    const raw = String(value || "").trim();
    if (!raw) return 0;

    const cleaned = raw
        .replace(",", " ")
        .replace(/\s+/g, " ")
        .trim();

    const match = cleaned.match(
        /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:\s+(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?\s*(am|pm)?)?$/i
    );
    if (!match) return 0;

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    let hour = Number(match[4] || 0);
    const minute = Number(match[5] || 0);
    const second = Number(match[6] || 0);
    const meridiem = String(match[7] || "").toLowerCase();

    if (day < 1 || day > 31 || month < 1 || month > 12) return 0;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return 0;

    if (meridiem) {
        if (hour < 1 || hour > 12) return 0;
        if (meridiem === "pm" && hour < 12) hour += 12;
        if (meridiem === "am" && hour === 12) hour = 0;
    }

    return new Date(year, month - 1, day, hour, minute, second).getTime();
}

function resolveTimestamp(data, fields) {
    for (const field of fields) {
        if (field in data) {
            const millis = toMillis(data[field]);
            if (millis > 0) return millis;
        }
    }
    return 0;
}

function describeJoinSource(user) {
    if (user.joinType !== "referral") return "Direct";
    return user.referredByName ? `Referral via ${user.referredByName}` : "Referral";
}

function shortenId(value) {
    const raw = String(value || "").trim();
    if (raw.length <= 14) return raw || "Unknown";
    return `${raw.slice(0, 6)}...${raw.slice(-4)}`;
}

function setText(el, text) {
    if (el) el.textContent = text;
}

function chooseEarlierPositive(current, candidate) {
    const curr = toNumber(current, 0);
    const next = toNumber(candidate, 0);
    if (curr <= 0) return next > 0 ? next : 0;
    if (next <= 0) return curr;
    return Math.min(curr, next);
}

function formatNumber(value) {
    return Math.floor(toNumber(value, 0)).toLocaleString();
}

function formatDateTime(ms) {
    if (!ms) return "-";
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return "-";

    return date.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function formatRelativeTime(ms) {
    if (!ms) return "-";
    const diff = Date.now() - ms;

    if (diff < 60 * 1000) return "Just now";
    if (diff < 60 * 60 * 1000) return `${Math.floor(diff / (60 * 1000))}m ago`;
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / (60 * 60 * 1000))}h ago`;
    return `${Math.floor(diff / (24 * 60 * 60 * 1000))}d ago`;
}

function chunkArray(list, size) {
    const chunks = [];
    for (let i = 0; i < list.length; i += size) {
        chunks.push(list.slice(i, i + size));
    }
    return chunks;
}

function capitalize(value) {
    if (!value) return "";
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function renderFeedItem(item) {
    return `
        <div class="feed-item">
            <div class="feed-title">${escapeHtml(item.message)}</div>
            <div class="feed-meta">${escapeHtml(formatDateTime(item.time))}</div>
        </div>
    `;
}

function initTheme() {
    const saved = localStorage.getItem("anvi_admin_theme");
    const preferred = saved || "dark";
    setTheme(preferred);
}

function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    setTheme(next);
}

function setTheme(theme) {
    const normalized = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", normalized);
    localStorage.setItem("anvi_admin_theme", normalized);

    if (refs.themeToggle) {
        refs.themeToggle.innerHTML = normalized === "dark"
            ? '<i class="ri-sun-line"></i>'
            : '<i class="ri-moon-line"></i>';
    }
}
