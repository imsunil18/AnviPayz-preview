import { 
    auth, db, onAuthStateChanged, 
    doc, getDoc, updateDoc, 
    collection, addDoc, 
    query, orderBy, getDocs, 
    increment, serverTimestamp 
} from "./firebase-config.js";

// --- ⚙️ CONFIGURATION ---
const POINTS_PER_TOKEN = 1000; 
const MIN_TOKENS_REQUIRED = 3; // Kam se kam 3 Token banne chahiye

// Global variable (Safety ke liye)
let userCurrentPoints = 0;

onAuthStateChanged(auth, async (user) => {
    if (user) {
        // Load data in parallel
        await loadWalletStats(user.uid);
        loadTransactionHistory(user.uid);
        setupExchangeLogic(user.uid);
    } else {
        window.location.href = "index.html";
    }
});

// --- 1. LOAD STATS (The "Balance 0" Fix) ---
async function loadWalletStats(uid) {
    try {
        const userDoc = await getDoc(doc(db, "users", uid));
        
        if (userDoc.exists()) {
            const data = userDoc.data();
            
            // 🔥 SMART BALANCE CHECK (Points ya Balance, jo bhi ho)
            userCurrentPoints = data.points || data.balance || 0;
            
            // 1. Main Points Balance
            const balanceEl = document.getElementById('wallet-balance');
            if (balanceEl) balanceEl.innerText = userCurrentPoints;

            // 2. Token Count Badge
            const tokenEl = document.getElementById('wallet-token-count');
            if (tokenEl) tokenEl.innerText = (data.tokens || 0).toFixed(2); // 2 decimal tak dikhaye

            // 3. Refer Income (Agar field nahi hai to 0)
            const referIncEl = document.getElementById('wallet-refer-income');
            if (referIncEl) referIncEl.innerText = data.referIncome || 0;

            // 4. Task Income
            const taskIncEl = document.getElementById('wallet-task-income');
            if (taskIncEl) taskIncEl.innerText = data.taskIncome || 0;
        }
    } catch (error) {
        console.error("Stats Error:", error);
    }
}

// --- 2. 💎 EXCHANGE LOGIC (Input 450 -> 0.45 Tokens) ---
function setupExchangeLogic(uid) {
    const pointsInput = document.getElementById('points-input');
    const tokenOutput = document.getElementById('token-output');
    const convertBtn = document.getElementById('convert-btn');
    const warningText = document.getElementById('min-warning');

    if (!pointsInput || !convertBtn) return;

    // A. Live Calculation (Jab user type karega)
    pointsInput.addEventListener('input', (e) => {
        const inputVal = parseFloat(e.target.value);
        
        // Agar value galat hai
        if (!inputVal || inputVal <= 0) {
            tokenOutput.innerText = "0.00";
            convertBtn.innerText = "Enter Points";
            convertBtn.disabled = true;
            convertBtn.style.opacity = "0.5";
            warningText.style.display = "none";
            return;
        }

        // Logic: 450 Points / 1000 = 0.45 Tokens
        const tokensCalculated = (inputVal / POINTS_PER_TOKEN).toFixed(2);
        tokenOutput.innerText = tokensCalculated;

        // Checks
        if (inputVal > userCurrentPoints) {
            convertBtn.disabled = true;
            convertBtn.innerText = "Not Enough Points";
            convertBtn.style.opacity = "0.5";
            warningText.style.display = "none";
        } 
        else if (tokensCalculated < MIN_TOKENS_REQUIRED) {
            convertBtn.disabled = true;
            convertBtn.innerText = `Min ${MIN_TOKENS_REQUIRED} Tokens Required`;
            convertBtn.style.opacity = "0.5";
            // Warning dikhao ki kam se kam 3000 points chahiye
            warningText.style.display = "block";
            warningText.innerText = `Minimum ${MIN_TOKENS_REQUIRED} Tokens (${MIN_TOKENS_REQUIRED * 1000} Points) required.`;
        } 
        else {
            // ✅ Sab Sahi Hai
            convertBtn.disabled = false;
            convertBtn.innerText = `Convert Now`;
            convertBtn.style.opacity = "1";
            convertBtn.style.cursor = "pointer";
            warningText.style.display = "none";
        }
    });

    // B. Convert Button Click (Secure Transaction)
    convertBtn.addEventListener('click', async () => {
        const inputVal = parseFloat(pointsInput.value);
        const tokensToAdd = parseFloat((inputVal / POINTS_PER_TOKEN).toFixed(2));

        // 🛡️ Final Security Check
        if (userCurrentPoints < inputVal) {
            alert("❌ Insufficient Points Balance!");
            return;
        }

        // Lock Button
        convertBtn.innerText = "Processing...";
        convertBtn.disabled = true;

        try {
            const userRef = doc(db, "users", uid);

            // 🔥 ATOMIC UPDATE (Sabse Secure Tarika)
            // Points Ghatao, Tokens Badhao ek hi jhatke mein
            await updateDoc(userRef, {
                points: increment(-inputVal),  // Points minus
                tokens: increment(tokensToAdd) // Tokens plus
            });

            // 📝 History Note Karo
            await addDoc(collection(db, "users", uid, "transactions"), {
                title: "Points Redeemed",
                description: `Converted ${inputVal} Points into ${tokensToAdd} Tokens`,
                amount: `-${inputVal}`,
                type: "debit", // Lal rang me dikhega
                date: Date.now(),
                timestamp: serverTimestamp()
            });

            await addDoc(collection(db, "users", uid, "notifications"), {
                title: "Points Converted",
                message: `${inputVal} points converted to ${tokensToAdd} tokens successfully.`,
                type: "info",
                read: false,
                actionUrl: "wallet.html",
                date: new Date().toISOString(),
                timestamp: serverTimestamp()
            });

            alert(`🎉 Success! You got ${tokensToAdd} Tokens.`);
            window.location.reload(); // Page refresh karo naya balance dekhne ke liye

        } catch (error) {
            console.error("Exchange Failed:", error);
            // Agar Database Rules ne mana kiya (e.g. balance negative ho raha tha)
            alert("⚠️ Transaction Failed. Check your balance.");
            convertBtn.disabled = false;
            convertBtn.innerText = "Try Again";
        }
    });
}

// --- 3. HISTORY LOADER (Standard Code) ---
async function loadTransactionHistory(uid) {
    const listContainer = document.getElementById('transaction-list');
    if (!listContainer) return;

    try {
        const q = query(collection(db, "users", uid, "transactions"), orderBy("date", "desc"));
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            listContainer.innerHTML = `<div style="text-align: center; padding: 2rem; color: #999;">No transactions found</div>`;
            return;
        }

        let html = "";
        querySnapshot.forEach((doc) => {
            const item = doc.data();
            const dateStr = new Date(item.date).toLocaleDateString();
            const isCredit = item.type === 'credit';
            const color = isCredit ? '#10b981' : '#ef4444';
            const sign = isCredit ? '+' : '';

            html += `
            <div class="list-item">
                <div class="list-icon" style="background: ${isCredit ? '#d1fae5' : '#fee2e2'}; color: ${color};">
                    <i class="${isCredit ? 'ri-arrow-down-line' : 'ri-arrow-up-line'}"></i>
                </div>
                <div class="list-info">
                    <div class="list-title">${item.title}</div>
                    <div class="list-sub">${item.description}</div>
                </div>
                <div style="text-align: right;">
                    <div class="list-amount" style="color: ${color};">${sign}${item.amount}</div>
                    <div style="font-size: 0.75rem; color: var(--text-muted);">${dateStr}</div>
                </div>
            </div>`;
        });
        listContainer.innerHTML = html;
    } catch (error) {
        console.error(error);
    }
}

