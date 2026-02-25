import { 
    auth, 
    db, 
    onAuthStateChanged, 
    onSnapshot,
    doc, 
    setDoc, 
    increment, 
    collection, 
    addDoc, 
    query, 
    where, 
    getDocs, 
    orderBy, 
    getDoc,
    serverTimestamp 
} from "./firebase-config.js";

let unsubscribeAdminTaskFeed = null;

// ==========================================
// 1. AUTH CHECK & INITIALIZATION (START)
// ==========================================

onAuthStateChanged(auth, async (user) => {
    if (user) {
        console.log("User Logged In:", user.uid);

        // A. Load Hardcoded Daily Tasks (Buttons)
        checkDailyCheckinStatus(user.uid);
        checkVideoWatchLimit(user.uid);
        initializeButtonListeners(user.uid);

        // B. Load Dynamic Admin Tasks (The Fix)
        loadAllTasksFromAdmin(user.uid);

        // C. Load User Stats (Wallet/History)
        fetchUserTaskStats(user.uid);
        fetchTaskHistoryList(user.uid);

    } else {
        // User not logged in, redirect
        console.log("No user, redirecting...");
        window.location.href = "index.html";
    }
});

// ==========================================
// 2. HELPER FUNCTIONS (Time & Dates)
// ==========================================

// Get today's date string specifically for India (IST)
// This prevents timezone bugs
function getIndiaDateString() {
    return new Date().toLocaleDateString("en-US", { timeZone: "Asia/Kolkata" });
}

// Calculate milliseconds left until midnight IST
function getTimeUntilMidnightIST() {
    const now = new Date();
    const nowIST = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const nextMidnight = new Date(nowIST);
    nextMidnight.setHours(24, 0, 0, 0);
    const timeDiff = nextMidnight.getTime() - nowIST.getTime();
    return new Date(now.getTime() + timeDiff) - now;
}

// Timer UI for Disabled Buttons
function startCountdownTimer(btnElement) {
    const updateTimer = () => {
        const msLeft = getTimeUntilMidnightIST();
        
        if (msLeft <= 0) {
            btnElement.innerText = "Ready! Reload Page";
            btnElement.disabled = false;
            return;
        }

        // Convert ms to H:M:S
        const h = Math.floor((msLeft / (1000 * 60 * 60)) % 24);
        const m = Math.floor((msLeft / (1000 * 60)) % 60);
        const s = Math.floor((msLeft / 1000) % 60);
        
        btnElement.innerText = `Wait ${h}h ${m}m ${s}s`;
    };

    updateTimer(); // Run once immediately
    setInterval(updateTimer, 1000); // Update every second
}

// ==========================================
// 3. HARDCODED DAILY TASKS (Check-in / Video)
// ==========================================

// Check if user already claimed Daily Bonus
async function checkDailyCheckinStatus(uid) {
    const btn = document.getElementById('btn-daily-checkin');
    if(!btn) return; // Exit if element not found in HTML
    
    const todayStr = getIndiaDateString();
    
    try {
        // Check history for 'daily_checkin' task on 'today's date'
        const q = query(
            collection(db, "users", uid, "task_history"), 
            where("taskId", "==", "daily_checkin"), 
            where("dateStr", "==", todayStr)
        );
        
        const snapshot = await getDocs(q);
        
        if (!snapshot.empty) {
            // Already claimed
            btn.disabled = true;
            btn.style.opacity = "0.6";
            btn.style.cursor = "not-allowed";
            btn.classList.add("btn-disabled"); // For styling if needed
            startCountdownTimer(btn);
        }
    } catch (e) { 
        console.error("Error checking daily status:", e); 
    }
}

// Check Video Watch Limit (Max 3 per day)
async function checkVideoWatchLimit(uid) {
    const btn = document.getElementById('btn-watch-video');
    if(!btn) return;

    const todayStr = getIndiaDateString();
    
    try {
        const q = query(
            collection(db, "users", uid, "task_history"), 
            where("taskId", "==", "watch_video"), 
            where("dateStr", "==", todayStr)
        );
        
        const snapshot = await getDocs(q);
        const watchedCount = snapshot.size;
        const maxLimit = 3;

        if (watchedCount < maxLimit) {
            btn.innerText = `Start (${watchedCount}/${maxLimit})`;
        } else {
            // Limit reached
            btn.disabled = true;
            btn.style.opacity = "0.6";
            btn.style.cursor = "not-allowed";
            startCountdownTimer(btn);
        }
    } catch (e) { 
        console.error("Error checking video limit:", e); 
    }
}

// Button Click Listeners
function initializeButtonListeners(uid) {
    
    // --- DAILY CHECK-IN BUTTON ---
    const dailyBtn = document.getElementById('btn-daily-checkin');
    if(dailyBtn) {
        dailyBtn.addEventListener('click', async () => {
            try {
                dailyBtn.innerText = "Processing...";
                dailyBtn.disabled = true;
                
                // Give 10 Coins
                await giveUserReward(uid, "daily_checkin", "Daily Check-in", 10, "Daily Bonus");
                
                alert("🎉 Success! +10 Coins added to wallet.");
                location.reload(); // Refresh to update UI
            } catch (e) {
                dailyBtn.disabled = false;
                dailyBtn.innerText = "Claim";
                alert("Error: " + e.message);
            }
        });
    }

    // --- WATCH VIDEO BUTTON ---
    const videoBtn = document.getElementById('btn-watch-video');
    if(videoBtn) {
        videoBtn.addEventListener('click', async () => {
            // Re-check limit before starting
            const todayStr = getIndiaDateString();
            const q = query(collection(db, "users", uid, "task_history"), where("taskId", "==", "watch_video"), where("dateStr", "==", todayStr));
            const snap = await getDocs(q);
            
            if(snap.size >= 3) {
                alert("Daily limit reached! Come back tomorrow.");
                location.reload();
                return;
            }

            // Fake Ad Logic
            if(confirm("Watch a short ad for 10 seconds to earn 20 Coins?")) {
                videoBtn.disabled = true;
                let timeLeft = 10;
                
                const timer = setInterval(async () => {
                    videoBtn.innerText = `Watching... ${timeLeft}s`;
                    timeLeft--;
                    
                    if (timeLeft < 0) {
                        clearInterval(timer);
                        try {
                            await giveUserReward(uid, "watch_video", "Watch Video", 20, "Video Reward");
                            alert("🎉 +20 Coins Added Successfully!");
                            location.reload();
                        } catch(e) { 
                            alert("Error: " + e.message); 
                            videoBtn.disabled = false;
                        }
                    }
                }, 1000);
            }
        });
    }
}

// ==========================================
// 4. 🔥 DYNAMIC ADMIN TASKS (LOADER)
// ==========================================

async function loadAllTasksFromAdmin(uid) {
    const hotContainer = document.getElementById('admin-task-container');
    const dailyContainer = document.getElementById('daily-task-container'); // Need this in HTML
    
    // Safety check: if containers don't exist, stop.
    if(!hotContainer) return;

    try {
        hotContainer.innerHTML = `<div style="text-align:center; padding:10px;"><div class="spinner"></div> Checking tasks...</div>`;

        // 1. Fetch User's Completed History (to hide one-time tasks)
        const histQ = query(collection(db, "users", uid, "task_history"));
        const histSnap = await getDocs(histQ);
        const completedIds = new Set(); // Using Set for fast lookup
        
        histSnap.forEach(doc => {
            const data = doc.data();
            completedIds.add(data.taskId);
        });

        // 2. Real-time listener: Admin adds/deletes tasks instantly visible
        if (unsubscribeAdminTaskFeed) unsubscribeAdminTaskFeed();

        unsubscribeAdminTaskFeed = onSnapshot(collection(db, "all_tasks"), (taskSnap) => {
            const now = Date.now();
            const allTasks = [];

            taskSnap.forEach((taskDoc) => {
                const taskData = taskDoc.data();
                allTasks.push({ id: taskDoc.id, ...taskData });
            });

            allTasks.sort((a, b) => parseFirebaseTime(b.createdAt) - parseFirebaseTime(a.createdAt));

            let hotTasksHTML = "";
            let dailyTasksHTML = "";
            let hasHotTasks = false;

            allTasks.forEach((task) => {
                const taskId = task.id;
                const status = (task.status || "active").toLowerCase();

                if (status !== "active") return;
                if (task.expiryTimestamp && Number(task.expiryTimestamp) < now) return;

                if (task.taskType === "daily") {
                    if (!completedIds.has(taskId)) {
                        dailyTasksHTML += createTaskCardHTML(taskId, task, "daily");
                    }
                } else if (!completedIds.has(taskId)) {
                    hasHotTasks = true;
                    hotTasksHTML += createTaskCardHTML(taskId, task, "hot");
                }
            });

            if (dailyContainer) {
                dailyContainer.innerHTML = dailyTasksHTML;
            }

            if (!hasHotTasks) {
                hotContainer.innerHTML = `<div style="text-align:center; padding:20px; color:var(--text-muted); font-size:0.9rem;">No new tasks available. Check back later!</div>`;
            } else {
                hotContainer.innerHTML = hotTasksHTML;
            }
        });

    } catch (error) {
        console.error("Admin Task Load Error:", error);
        hotContainer.innerHTML = `<div style="text-align:center; color:#ef4444;">Failed to load tasks. Check internet.</div>`;
    }
}

function parseFirebaseTime(value) {
    if (!value) return 0;
    if (typeof value === "number") return value > 10000000000 ? value : value * 1000;
    if (typeof value === "string") {
        const parsed = Date.parse(value);
        return Number.isNaN(parsed) ? 0 : parsed;
    }
    if (typeof value.toMillis === "function") return value.toMillis();
    if (typeof value.seconds === "number") return value.seconds * 1000;
    return 0;
}

function escapeForInlineJs(value) {
    return String(value ?? "")
        .replace(/\\/g, "\\\\")
        .replace(/'/g, "\\'")
        .replace(/\r?\n/g, " ");
}

// Helper to generate consistent HTML for Task Cards
function createTaskCardHTML(taskId, task, type) {
    // Styling based on type
    const isDaily = type === 'daily';
    const icon = isDaily ? 'ri-calendar-todo-fill' : 'ri-fire-fill';
    const iconBg = isDaily ? 'rgba(16, 185, 129, 0.1)' : 'rgba(0, 167, 154, 0.1)';
    const iconColor = isDaily ? '#10b981' : '#00A79A';
    const btnText = isDaily ? 'Claim' : 'Start';
    const safeTaskId = escapeForInlineJs(taskId);
    const safeLink = escapeForInlineJs(task?.link || "#");
    const safeTitle = escapeForInlineJs(task?.title || "Task");
    const safePoints = Number(task?.rewardPoints) || 0;

    return `
    <div class="card" style="margin-bottom: 12px; border: 1px solid var(--border);">
        <div class="list-item" style="border:none; padding:0;">
            <div class="list-icon" style="background: ${iconBg}; color: ${iconColor};">
                <i class="${icon}"></i>
            </div>
            <div class="list-info">
                <div class="list-title">${task.title}</div>
                <div class="list-sub">${task.description || 'Complete this task to earn coins.'}</div>
                <div style="font-size:0.75rem; color:#f59e0b; font-weight:700; margin-top:4px; display:flex; align-items:center; gap:4px;">
                    <i class="ri-coin-fill"></i> +${safePoints}
                </div>
            </div>
            <button onclick="window.handleGlobalTaskClick('${safeTaskId}', '${safeLink}', ${safePoints}, '${safeTitle}')" 
                class="btn-primary" 
                style="padding: 8px 16px; font-size: 0.8rem; width: auto; min-width: 80px;">
                ${btnText}
            </button>
        </div>
    </div>`;
}

// ==========================================
// 5. GLOBAL TASK CLICK HANDLER
// ==========================================
// Attached to window so HTML onClick works
window.handleGlobalTaskClick = async (taskId, link, points, title) => {
    const user = auth.currentUser;
    if (!user) return;

    if(!confirm(`Start Task: "${title}"?\nReward: ${points} Coins`)) return;

    // Open Link if exists
    if(link && link !== "#") {
        window.open(link, '_blank');
    }

    // Processing Simulation (Optional: Add delay here for "verify")
    // For now, Instant Reward
    try {
        await giveUserReward(user.uid, taskId, title, points, "Task Reward");
        alert(`Verified! +${points} Coins Added.`);
        location.reload();
    } catch (e) {
        console.error(e);
        alert("Error: " + e.message);
    }
};

// ==========================================
// 6. CORE REWARD FUNCTION (The Bank)
// ==========================================

async function giveUserReward(uid, taskId, title, points, transTitle) {
    const todayStr = getIndiaDateString();
    
    // 1. Update User Balance (Atomic Increment)
    const userRef = doc(db, "users", uid);
    await setDoc(userRef, {
        balance: increment(points),
        taskIncome: increment(points),
        totalTasks: increment(1),
        lastActive: serverTimestamp()
    }, { merge: true });

    // 2. Add to Task History (To prevent repeating)
    await addDoc(collection(db, "users", uid, "task_history"), {
        taskId: taskId,
        title: title,
        reward: points,
        date: new Date().toISOString(),
        dateStr: todayStr,
        timestamp: serverTimestamp()
    });

    // 3. Add to Transaction Ledger (For Wallet Page)
    await addDoc(collection(db, "users", uid, "transactions"), {
        title: transTitle,
        description: `Completed: ${title}`,
        amount: points,
        type: "credit",
        date: new Date().toISOString(),
        timestamp: serverTimestamp()
    });

    // 4. Add user notification
    await addDoc(collection(db, "users", uid, "notifications"), {
        title: "Task Reward Added",
        message: `You earned ${points} points from "${title}".`,
        type: "success",
        read: false,
        actionUrl: "tasks.html",
        date: new Date().toISOString(),
        timestamp: serverTimestamp()
    });
}

/// ==========================================
// 7. STATS & HISTORY LIST LOADING (SAFE MODE)
// ==========================================

async function fetchUserTaskStats(uid) {
    try {
        // Simple query without complex sorting
        const q = query(collection(db, "users", uid, "task_history"));
        const snapshot = await getDocs(q);
        
        let totalEarned = 0;
        snapshot.forEach(doc => {
            const data = doc.data();
            // Safety check: Agar reward number hai toh add karo
            totalEarned += Number(data.reward || 0);
        });

        // Update UI
        const earnedEl = document.getElementById('task-total-earned');
        const countEl = document.getElementById('task-completed-count');
        
        if(earnedEl) earnedEl.innerText = totalEarned;
        if(countEl) countEl.innerText = snapshot.size;

    } catch (e) { 
        console.error("Stats Error:", e); 
    }
}

async function fetchTaskHistoryList(uid) {
    const container = document.getElementById('task-history-list');
    if(!container) return;

    try {
        // 🔥 SAFE MODE: Filhal sorting hata di hai taaki data dikhe
        // Baad me hum Index bana lenge
        const q = query(collection(db, "users", uid, "task_history"));
        
        const snapshot = await getDocs(q);

        if (snapshot.empty) {
            container.innerHTML = `<div style="text-align:center; color:var(--text-muted); padding:20px;">No history found.</div>`;
            return;
        }

        // JavaScript me sort karenge (Safe way)
        const historyData = [];
        snapshot.forEach(doc => historyData.push(doc.data()));

        // Sort locally by date (Newest first)
        historyData.sort((a, b) => new Date(b.date) - new Date(a.date));

        let html = "";
        historyData.forEach(item => {
            // Date Format Fix
            const dateObj = new Date(item.date);
            const dateDisplay = isNaN(dateObj) ? "Recent" : dateObj.toLocaleDateString();
            
            html += `
            <div class="card" style="margin-bottom:10px; padding: 15px; opacity: 0.9; border-left: 4px solid #10b981;">
                <div class="list-item" style="border:none; padding:0;">
                    <div class="list-icon" style="background: rgba(16, 185, 129, 0.1); color: #10b981;">
                        <i class="ri-checkbox-circle-line"></i>
                    </div>
                    <div class="list-info">
                        <div class="list-title" style="color:var(--text-main); font-weight:600;">${item.title}</div>
                        <div class="list-sub" style="font-size:0.75rem;">${dateDisplay}</div>
                    </div>
                    <div style="font-weight:bold; color:#10b981; font-size:1rem;">+${item.reward}</div>
                </div>
            </div>`;
        });
        container.innerHTML = html;

    } catch (e) { 
        console.error("History Error:", e);
        container.innerHTML = `<div style="text-align:center; color:red;">Error loading data.</div>`;
    }
}
