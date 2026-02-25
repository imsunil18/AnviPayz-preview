import {
    auth,
    db,
    onAuthStateChanged,
    collection,
    query,
    orderBy,
    onSnapshot,
    doc,
    updateDoc,
    getDoc
} from "./firebase-config.js";

let unsubscribeNotifications = null;

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "index.html";
        return;
    }

    await loadTokenBadge(user.uid);
    subscribeNotifications(user.uid);
});

async function loadTokenBadge(uid) {
    try {
        const snap = await getDoc(doc(db, "users", uid));
        if (!snap.exists()) return;
        const data = snap.data();
        const tokens = Number(data.tokens || 0).toFixed(2);

        const headerToken = document.getElementById("header-token-count");
        if (headerToken) headerToken.innerText = tokens;

        const mobileToken = document.getElementById("mobile-token-count");
        if (mobileToken) mobileToken.innerText = tokens;
    } catch (error) {
        console.warn("Token badge load skipped:", error?.message || error);
    }
}

function subscribeNotifications(uid) {
    const listContainer = document.getElementById("notification-list");
    if (!listContainer) return;

    if (unsubscribeNotifications) unsubscribeNotifications();

    const q = query(
        collection(db, "users", uid, "notifications"),
        orderBy("date", "desc")
    );

    unsubscribeNotifications = onSnapshot(q, (snapshot) => {
        const items = [];
        snapshot.forEach((snap) => {
            const data = snap.data() || {};
            items.push({ id: snap.id, ...data });
        });

        const unreadCount = items.filter((item) => !item.read).length;
        updateUnreadUI(unreadCount);

        if (!items.length) {
            listContainer.innerHTML = `
                <div style="text-align: center; padding: 3rem 1rem; color: var(--text-muted);">
                    <i class="ri-notification-off-line" style="font-size: 2.4rem; display:block; margin-bottom: 0.8rem;"></i>
                    <p style="font-size: 1rem; font-weight: 600;">No notifications yet</p>
                    <p style="font-size: 0.85rem;">Your task/refer/token activity updates will show here.</p>
                </div>`;
            return;
        }

        listContainer.innerHTML = items.map((item) => renderNotificationCard(item)).join("");
        attachCardHandlers(uid);
    }, (error) => {
        console.error("Notification listener error:", error);
        listContainer.innerHTML = `<p style="text-align:center; color:#ef4444;">Failed to load notifications.</p>`;
    });
}

function updateUnreadUI(unreadCount) {
    const label = document.getElementById("unread-count-label");
    if (label) label.textContent = `Unread: ${unreadCount}`;

    const headerBadge = document.getElementById("header-unread-badge");
    if (headerBadge) headerBadge.textContent = `${unreadCount} Unread`;

    const mobileBadge = document.getElementById("mobile-unread-badge");
    if (mobileBadge) mobileBadge.textContent = `${unreadCount} Unread`;

    if (unreadCount > 0) {
        document.title = `(${unreadCount}) Notifications - AnviPayz`;
    } else {
        document.title = "Notifications - AnviPayz";
    }
}

function renderNotificationCard(item) {
    const date = parseNotificationDate(item.date);
    const dateStr = date.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
    const timeStr = date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });

    const unreadClass = item.read ? "" : "notification-unread";
    const icon = pickIcon(item);

    const actionUrl = item.actionUrl ? String(item.actionUrl) : "";

    return `
        <article class="card notification-card ${unreadClass}" data-id="${item.id}" data-url="${escapeHtml(actionUrl)}"
            style="padding:1.05rem 1.05rem 1rem; margin-bottom:0; cursor:pointer; border-left: 4px solid ${icon.color};">
            <div style="display:flex; gap:0.9rem; align-items:flex-start;">
                <div style="width:48px; height:48px; border-radius:14px; background:${icon.bg}; color:${icon.color}; display:flex; align-items:center; justify-content:center; font-size:1.3rem; flex-shrink:0;">
                    <i class="${icon.className}"></i>
                </div>
                <div style="flex:1; min-width:0;">
                    <div style="display:flex; justify-content:space-between; gap:10px; align-items:flex-start; margin-bottom:4px;">
                        <h4 style="font-size:1rem; line-height:1.35; margin:0; color:var(--text-main);">${escapeHtml(item.title || "Update")}</h4>
                        <span style="font-size:0.72rem; color:var(--text-muted); white-space:nowrap;">${dateStr}</span>
                    </div>
                    <p style="margin:0; font-size:0.92rem; line-height:1.58; color:var(--text-muted);">${escapeHtml(item.message || "")}</p>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:9px;">
                        <span style="font-size:0.74rem; color:var(--text-muted);">${timeStr}</span>
                        <button class="mark-read-btn" data-id="${item.id}" style="font-size:0.72rem; font-weight:700; color:${item.read ? '#94a3b8' : '#0f766e'}; background:${item.read ? 'rgba(148,163,184,.12)' : 'rgba(16,185,129,.12)'}; border:1px solid ${item.read ? 'rgba(148,163,184,.25)' : 'rgba(16,185,129,.26)'}; border-radius:999px; padding:4px 9px; cursor:pointer;">
                            ${item.read ? "Read" : "Mark Read"}
                        </button>
                    </div>
                </div>
            </div>
        </article>`;
}

function pickIcon(item) {
    const title = String(item.title || "").toLowerCase();
    const type = String(item.type || "").toLowerCase();

    if (type === "success" || title.includes("bonus") || title.includes("earned")) {
        return { className: "ri-gift-2-fill", color: "#10b981", bg: "rgba(16,185,129,.14)" };
    }
    if (title.includes("refer")) {
        return { className: "ri-group-fill", color: "#f59e0b", bg: "rgba(245,158,11,.14)" };
    }
    if (title.includes("token") || title.includes("convert")) {
        return { className: "ri-coin-fill", color: "#0ea5e9", bg: "rgba(14,165,233,.14)" };
    }
    return { className: "ri-notification-3-fill", color: "#4f46e5", bg: "rgba(79,70,229,.14)" };
}

function attachCardHandlers(uid) {
    const container = document.getElementById("notification-list");
    if (!container) return;

    container.querySelectorAll(".mark-read-btn").forEach((btn) => {
        btn.addEventListener("click", async (event) => {
            event.stopPropagation();
            const id = btn.dataset.id;
            if (!id) return;
            await markAsRead(uid, id);
        });
    });

    container.querySelectorAll(".notification-card").forEach((card) => {
        card.addEventListener("click", async () => {
            const id = card.dataset.id;
            if (!id) return;

            await markAsRead(uid, id);

            const url = (card.dataset.url || "").trim();
            if (url && url !== "#") {
                window.location.href = url;
            }
        });
    });
}

async function markAsRead(uid, id) {
    try {
        const notificationRef = doc(db, "users", uid, "notifications", id);
        await updateDoc(notificationRef, {
            read: true,
            readAt: new Date().toISOString()
        });
    } catch (error) {
        console.warn("markAsRead skipped:", error?.message || error);
    }
}

function parseNotificationDate(value) {
    if (!value) return new Date();
    if (typeof value === "number") return new Date(value);
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return new Date();
    return parsed;
}

function escapeHtml(value) {
    return String(value || "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}
