import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { 
    getAuth, 
    signInWithEmailAndPassword, 
    onAuthStateChanged, 
    signOut, 
    sendPasswordResetEmail 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

import { 
    getFirestore, 
    doc, 
    getDoc, 
    updateDoc, 
    collection, 
    query, 
    where, 
    getDocs, 
    getDocsFromServer,
    orderBy, 
    limit, 
    deleteDoc, 
    onSnapshot, 
    serverTimestamp,
    increment,
    writeBatch,
    addDoc
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Tumhari Config
const firebaseConfig = {
    apiKey: "AIzaSyCYPHQN5fbIb2pXZyxtx9UDwQ5SBgvJ3Yk",
    authDomain: "anvipayz-7f367.firebaseapp.com",
    projectId: "anvipayz-7f367",
    storageBucket: "anvipayz-7f367.firebasestorage.app",
    messagingSenderId: "626938499016",
    appId: "1:626938499016:web:00e560470981be419d3afd"
};

// App Initialize
const app = initializeApp(firebaseConfig, "ADMIN_DASHBOARD");
const auth = getAuth(app);
const db = getFirestore(app);

export { 
    auth, db, 
    signInWithEmailAndPassword, onAuthStateChanged, signOut, sendPasswordResetEmail,
    doc, getDoc, updateDoc, collection, query, where, getDocs, getDocsFromServer, orderBy, limit, deleteDoc, onSnapshot, serverTimestamp, increment, writeBatch, addDoc 
};
