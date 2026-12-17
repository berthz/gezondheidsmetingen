import { initializeApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-storage.js";
import { getFunctions } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";

const firebaseConfig = {
  //firebaseconfig
    apiKey: "AIzaSyBFSwN7sbLcHojfXQC-GHboUn-sMEX_ysg",
    authDomain: "gezondheidsmetingen.firebaseapp.com",
	databaseURL: "https://gezondheidsmetingen-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "gezondheidsmetingen",
    storageBucket: "gezondheidsmetingen.firebasestorage.app",
    messagingSenderId: "303121151963",
    appId: "1:303121151963:web:ba93b85a9458e61fd999fe"
};

export const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const functions = getFunctions(app, "europe-west1");
export const provider = new GoogleAuthProvider();
