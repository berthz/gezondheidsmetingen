import { state } from "./state.js";
import { db, auth, provider } from "./firebase.js";
import { onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { onValue, ref } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { initializeUI } from "./ui.js";
import { syncOfflineData, toonLijst, toonTabel } from "./measurements.js";
import { tekenGrafiek, tekenCombi, wisMetingGrafiek } from "./charts.js";
import { updateDoelUI, toonDagTabel, updateInzichten, loadDagFormulier, updateDailyKcalSummary } from "./daily.js";
import { updateInstellingenUI, updateGoogleHealthConnectionUI, initializeFoodProfileControls, initializeCustomProductManager, updateFoodProfileUI } from "./settings.js";
import { updateDashboard, wisDashboard } from "./dashboard.js";
import { initializeRecipesUI, startRecipeData, stopRecipeData, updateRecipeTasteUI } from "./recipes.js";
import { initializeDailyFoodUI } from "./dailyFood.js";
import { initializeDayFoodManager } from "./dayFoodManager.js";
import { initializeRecipeAgentUI } from "./recipeAgent.js";
import { initializeHelpMode } from "./helpMode.js";
import { initializeNevoAliasManager } from "./nevoAliasManager.js";
import "./exports.js";
import { initializeSystemStatus } from "./systemStatusPage.js";
import { initializeWeekMenu } from "./weekMenu.js";
import { recordSystemStatus } from "./systemStatusStore.js";

const databaseUnsubscribers = [];

function stopDatabaseListeners(){
    databaseUnsubscribers.forEach(unsubscribe => unsubscribe());
    databaseUnsubscribers.length = 0;
}

window.login = function(){
    signInWithPopup(auth, provider)
        .then(result => {
            console.log("Ingelogd:", result.user.email);
        })
        .catch(error => {
            console.error(error);
            alert("Inloggen is niet gelukt. Controleer je verbinding en probeer het opnieuw.");
        });
}
window.logout = function(){
    signOut(auth)
        .then(() => {
            console.log("Uitgelogd");
        })
        .catch(error => {
            console.error(error);
            alert("Uitloggen is niet gelukt. Probeer het opnieuw.");
        });
}

onAuthStateChanged(auth, (user) => {
    stopDatabaseListeners();
    stopRecipeData();
    state.currentUser = user;
    state.dayDataLoaded = false;
    state.dagDataFirebase = [];
    window.dispatchEvent(new Event("auth-state-updated"));

    if (user) {
        databaseUnsubscribers.push(onValue(ref(db, ".info/connected"), snapshot => {
            recordSystemStatus("firebase", snapshot.val() === true ? "ok" : "warning",
                snapshot.val() === true ? "Firebase Database is verbonden." : "Firebase Database is momenteel niet verbonden.", user.uid);
        }));
		document.body.classList.add("authenticated");
		syncOfflineData();
        state.userName = user.displayName || user.email;
        document.getElementById("userInfo").innerText = state.userName;
        document.getElementById("loginBtn").style.display = "none";
        document.getElementById("logoutBtn").style.display = "inline-block";
        document.getElementById("settingsBtn").style.display = "inline-flex";
        document.getElementById("helpModeBtn").style.display = "inline-flex";
        updateGoogleHealthConnectionUI();

        console.log("Ingelogd:", state.userName);
        startRecipeData(user.uid);

        // 🔥 METINGEN
        databaseUnsubscribers.push(onValue(ref(db, "metingen/" + user.uid), (snapshot) => {
            if (state.currentUser?.uid !== user.uid) return;
            let data = snapshot.val();
            state.firebaseData = data ? Object.values(data) : [];
            toonLijst();
            toonTabel();
            tekenGrafiek();
            updateDashboard();
            updateInstellingenUI();
        }, (error) => {
            if (state.currentUser?.uid !== user.uid) return;
            console.error("Metingen konden niet worden geladen:", error);
            alert("Je metingen konden niet worden geladen. Controleer je verbinding en toegang.");
        }));

        // 🔥 DOEL
        databaseUnsubscribers.push(onValue(ref(db, "doel/" + user.uid), (snapshot) => {
            if (state.currentUser?.uid !== user.uid) return;
            state.doelData = snapshot.val() || {};
            updateDoelUI();
            updateDashboard();
            updateInstellingenUI();
        }, (error) => {
            if (state.currentUser?.uid !== user.uid) return;
            console.error("Het doel kon niet worden geladen:", error);
            alert("Je doel kon niet worden geladen. Controleer je verbinding en toegang.");
        }));

        // 🔥 CALORIE-INSTELLINGEN
        databaseUnsubscribers.push(onValue(ref(db, "instellingen/" + user.uid), (snapshot) => {
            if (state.currentUser?.uid !== user.uid) return;
            state.instellingenData = snapshot.val() || {};
            window.dispatchEvent(new Event("instellingen-bijgewerkt"));
            updateInstellingenUI();
            updateFoodProfileUI();
            updateRecipeTasteUI();
            updateDoelUI();
            toonDagTabel();
        }, (error) => {
            if (state.currentUser?.uid !== user.uid) return;
            console.error("Instellingen konden niet worden geladen:", error);
            alert("De instellingen konden niet worden geladen. Controleer je verbinding en toegang.");
        }));

        // 🔥 DAGDATA
        databaseUnsubscribers.push(onValue(ref(db, "dagData/" + user.uid), (snapshot) => {
            if (state.currentUser?.uid !== user.uid) return;
            let data = snapshot.val();
            state.dagDataFirebase = data ? Object.values(data) : [];
            state.dayDataLoaded = true;
            window.dispatchEvent(new Event("dagregistraties-bijgewerkt"));
            window.dispatchEvent(new Event("productverwijzingen-bijgewerkt"));
            toonDagTabel();
            updateDoelUI();
            updateDashboard();
            updateDailyKcalSummary();
			const dailyDate = document.getElementById("doelDatum")?.value;
			const activeDailyInputs = ["kcalIn", "manualCarbsIn", "manualProteinIn", "manualFatIn", "stappen", "sport"];
			if (dailyDate && !activeDailyInputs.includes(document.activeElement?.id)) loadDagFormulier(dailyDate);
			window.renderDailyFoodEditor?.(dailyDate);
        }, (error) => {
            if (state.currentUser?.uid !== user.uid) return;
            console.error("Daggegevens konden niet worden geladen:", error);
            alert("Je daggegevens konden niet worden geladen. Controleer je verbinding en toegang.");
        }));

    } else {
		document.body.classList.remove("authenticated");
        state.userName = "";
        state.firebaseData = [];
        state.doelData = {};
        state.instellingenData = null;
        state.dagDataFirebase = [];
        state.dayDataLoaded = false;
        state.recipeData = [];
        state.nevoProducts = [];
        state.customFoods = [];
        state.nevoMeta = null;
        state.doelChart?.destroy();
        state.trendChart?.destroy();
        state.doelChart = null;
        state.trendChart = null;
        wisDashboard();
        wisMetingGrafiek();
        updateFoodProfileUI();
        updateRecipeTasteUI();
        document.getElementById("userInfo").innerText = "";
        document.getElementById("loginBtn").style.display = "inline-block";
        document.getElementById("logoutBtn").style.display = "none";
        document.getElementById("settingsBtn").style.display = "none";
        document.getElementById("helpModeBtn").style.display = "none";
        toonLijst();
        toonTabel();
        toonDagTabel();
        document.getElementById("goalSummaryGoal").innerText = "";
        document.getElementById("goalSummaryStart").innerText = "";
        document.getElementById("goalProgressTarget").innerText = "—";
        document.getElementById("goalTotalDeficit").innerText = "—";
        document.getElementById("goalStartDate").innerText = "—";
        document.getElementById("goalProgressSince").innerText = "Stel eerst een doel in";
        document.getElementById("voortgangPercentage").innerText = "0%";
        document.getElementById("voortgangTekst").innerText = "";
        document.getElementById("inzichten").innerText = "";
        document.getElementById("voorspelling").innerText = "";
        updateDashboard();
        updateInstellingenUI();
    }
});

window.addEventListener("calorie-instellingen-gewijzigd", () => {
    updateDoelUI();
    toonDagTabel();
    updateDashboard();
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
        updateDashboard();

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
    updateDashboard();

    if(state.grafiekModus === "single"){
        tekenGrafiek();
    } else {
        tekenCombi();
    }
});

window.lucide?.createIcons();

window.addEventListener("load", () => {
    initializeHelpMode();
    initializeUI();
    initializeRecipesUI();
    initializeFoodProfileControls();
    initializeCustomProductManager();
    initializeNevoAliasManager();
    initializeDailyFoodUI();
    initializeDayFoodManager();
    initializeRecipeAgentUI();
    initializeSystemStatus();
    initializeWeekMenu();
    if (window.appBootHealth) window.appBootHealth.ready = true;
}, { once: true });
