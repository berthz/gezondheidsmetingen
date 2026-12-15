import { state } from "./state.js";
import { db, auth, provider } from "./firebase.js";
import { onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { onValue, ref } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { initializeUI } from "./ui.js";
import { syncOfflineData, toonLijst, toonTabel } from "./measurements.js";
import { tekenGrafiek, tekenCombi } from "./charts.js";
import { updateDoelUI, toonDagTabel, updateInzichten } from "./daily.js";
import "./exports.js";

window.login = function(){
    signInWithPopup(auth, provider)
        .then(result => {
            console.log("Ingelogd:", result.user.email);
        })
        .catch(error => {
            console.error(error);
        });
}
window.logout = function(){
    signOut(auth)
        .then(() => {
            console.log("Uitgelogd");
        })
        .catch(error => {
            console.error(error);
        });
}

onAuthStateChanged(auth, (user) => {
    state.currentUser = user;

    if (user) {
		document.body.classList.add("authenticated");
		syncOfflineData();
        state.userName = user.displayName || user.email;
        document.getElementById("userInfo").innerText = state.userName;
        document.getElementById("loginBtn").style.display = "none";
        document.getElementById("logoutBtn").style.display = "inline-block";

        console.log("Ingelogd:", state.userName);

        // 🔥 METINGEN
        onValue(ref(db, "metingen/" + user.uid), (snapshot) => {
            let data = snapshot.val();
            state.firebaseData = data ? Object.values(data) : [];
            toonLijst();
            toonTabel();
            tekenGrafiek();
        });

        // 🔥 DOEL
        onValue(ref(db, "doel/" + user.uid), (snapshot) => {
            state.doelData = snapshot.val() || {};
            updateDoelUI();
        });

        // 🔥 DAGDATA
        onValue(ref(db, "dagData/" + user.uid), (snapshot) => {
            let data = snapshot.val();
            state.dagDataFirebase = data ? Object.values(data) : [];
            toonDagTabel();
            updateDoelUI();
        });

    } else {
		document.body.classList.remove("authenticated");
        document.getElementById("userInfo").innerText = "";
        document.getElementById("loginBtn").style.display = "inline-block";
        document.getElementById("logoutBtn").style.display = "none";
    }
});

window.addEventListener("online", () => {
    console.log("Weer online → sync starten");
    syncOfflineData();
});

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then(reg => {
        reg.update();
    });
}

document.addEventListener("visibilitychange", () => {

    if(document.visibilityState === "visible"){

        console.log("App opnieuw zichtbaar");

        // 🔥 UI opnieuw opbouwen
        toonLijst();
        toonTabel();
        toonDagTabel();

        updateDoelUI();
        updateInzichten();

        // 🔥 actieve grafiek opnieuw tekenen
        if(state.grafiekModus === "single"){
            tekenGrafiek();
        } else {
            tekenCombi();
        }
    }
});

window.addEventListener("pageshow", () => {

    console.log("Pagina opnieuw zichtbaar");

    toonLijst();
    toonTabel();
    toonDagTabel();

    updateDoelUI();
    updateInzichten();

    if(state.grafiekModus === "single"){
        tekenGrafiek();
    } else {
        tekenCombi();
    }
});

lucide.createIcons();

window.addEventListener("load", initializeUI, { once: true });
