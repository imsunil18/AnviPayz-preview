import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  RecaptchaVerifier,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  isSignInWithEmailLink,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
  setPersistence,           
  browserLocalPersistence   
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  collection,
  addDoc,
  query,
  where,
  getDocs,
  increment,
  orderBy,
  limit,
  // 👇 SIRF YE 3 CHEEZEIN ADD KI HAIN (Admin ke liye)
  deleteDoc,       // ✅ Task delete karne ke liye
  onSnapshot,      // ✅ Live Feed dekhne ke liye
  serverTimestamp  // ✅ Sahi time note karne ke liye
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// ✅ AAPKI ORIGINAL CONFIGURATION (No Changes)
const firebaseConfig = {
  apiKey: "AIzaSyCYPHQN5fbIb2pXZyxtx9UDwQ5SBgvJ3Yk",
  authDomain: "anvipayz-7f367.firebaseapp.com",
  projectId: "anvipayz-7f367",
  storageBucket: "anvipayz-7f367.firebasestorage.app",
  messagingSenderId: "626938499016",
  appId: "1:626938499016:web:00e560470981be419d3afd"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence);
const db = getFirestore(app);

// Export sab ek saath
export {
  auth, db,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  RecaptchaVerifier,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  isSignInWithEmailLink,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
  setPersistence,           
  browserLocalPersistence,   
  doc,
  setDoc,
  getDoc,
  updateDoc,
  collection,
  addDoc,
  query,
  where,
  getDocs,
  increment,
  orderBy,
  limit,
  // 👇 YE BHI EXPORT KIYA
  deleteDoc,       // ✅ Added
  onSnapshot,      // ✅ Added
  serverTimestamp  // ✅ Added
};
