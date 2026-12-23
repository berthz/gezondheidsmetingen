const EXPLANATIONS = {
    tabBtnMetingen: "Je dashboard met je laatste metingen, gewichtsverloop en dagoverzicht.",
    tabBtnAnalyse: "Bekijk grafieken en maak exports van je meet- en daggegevens.",
    tabBtnDoel: "Stel je doel in en bekijk je dagelijkse invoer en voortgang.",
    tabBtnRecepten: "Bekijk, voeg toe en beheer je recepten.",
    tabBtnReceptenAgent: "Laat recepten voorstellen op basis van een opdracht en je voorkeuren.",
    tabBtnSmaakprofiel: "Beheer welke ingrediënten, groepen en keukens je graag eet of juist vermijdt.",
    tabBtnVoedingsmiddelen: "Zoek producten in NEVO en beheer je eigen voedingsmiddelen.",
    settingsBtn: "Beheer appinstellingen, productgegevens en koppelingen.",
    "measurement-form": "Voer een nieuwe lichaamsmeting in en sla die op.",
    recipeDetail: "Bekijk ingrediënten, voedingswaarden en bereidingsstappen van dit recept.",
    recipeEditor: "Voer een recept in of laat een controleerbaar concept maken.",
    goalForm: "Stel je gewichtsdoel en de startdatum in.",
    dailyEntry: "Registreer je voeding, stappen en sport voor de gekozen datum.",
    dailyFoodManager: "Voeg losse producten, recepten, spraak- of foto-invoer toe aan deze dag.",
    dailyOverview: "Bekijk de voedingsinname, stappen en het berekende verbruik per dag.",
    recipeList: "Zoek en filter je opgeslagen recepten.",
    recipeAgentSearch: "Geef de agent een opdracht en kies hoeveel receptvoorstellen je wilt ontvangen.",
    recipeAgentSchedule: "Plan terugkerend receptonderzoek. Dit kan doorgaan als de app gesloten is.",
    recipeAgentResults: "Bekijk voorstellen. Ze komen pas in je receptenboek wanneer je ze zelf toevoegt.",
    foodProfile: "Stel je eetvoorkeuren in. De receptenagent gebruikt die wanneer je het smaakprofiel aanvinkt.",
    customFoodManager: "Voeg eigen producten toe en wijzig of verwijder bestaande producten.",
    googleHealthCard: "Koppel Google Health om stappen automatisch in je dagregistratie te laten ophalen."
};

const CLASS_EXPLANATIONS = {
    "summary-weight-card": "Je meest recente gewicht en het verschil met de vorige meting.",
    "summary-progress-card": "Je voortgang richting het ingestelde gewichtsdoel.",
    "summary-day-card": "Je kcalbalans van de geselecteerde dag.",
    "dashboard-weight-card": "Grafiek van je gewicht over tijd.",
    "dashboard-daily-card": "Dagoverzicht met inname, verbruik, stappen en macro’s.",
    "recent-measurements-card": "Je laatst opgeslagen metingen.",
    "analysis-chart-card": "Kies meetwaarden en bekijk ze in een grafiek.",
    "analysis-export-card": "Maak een PDF-rapport van je metingen.",
    "analysis-backup-card": "Exporteer of importeer je meet- en daggegevens.",
    "goal-form-card": "Stel je gewichtsdoel en de startdatum in.",
    "daily-entry-card": "Registreer je voeding, stappen en sport voor de gekozen datum.",
    "day-food-manager": "Voeg losse producten, recepten, spraak- of foto-invoer toe aan deze dag.",
    "daily-overview-card": "Bekijk de voedingsinname, stappen en het berekende verbruik per dag.",
    "goal-progress-card": "Bekijk je voortgang richting het gewichtsdoel.",
    "goal-trend-card": "Bekijk hoe je voortgang en dagresultaten zich ontwikkelen over tijd.",
    "recipe-list-card": "Zoek en filter je opgeslagen recepten.",
    "recipe-day-log-card": "Bekijk recepten die aan de gekozen dag zijn toegevoegd.",
    "recipe-agent-search-card": "Geef de agent een opdracht en kies hoeveel receptvoorstellen je wilt ontvangen.",
    "recipe-agent-schedule-card": "Plan terugkerend receptonderzoek. Dit kan doorgaan als de app gesloten is.",
    "recipe-agent-results-card": "Bekijk voorstellen. Ze komen pas in je receptenboek wanneer je ze zelf toevoegt.",
    "food-profile-card": "Stel je eetvoorkeuren in. De receptenagent gebruikt die wanneer je het smaakprofiel aanvinkt.",
    "custom-food-manager": "Voeg eigen producten toe en wijzig of verwijder bestaande producten.",
    "google-health-card": "Koppel Google Health om stappen automatisch in je dagregistratie te laten ophalen."
};

const SECTION_SELECTOR = ".dashboard-heading, .analysis-page-heading, .recipe-page-heading, .settings-heading, .goal-page-heading, .card, .summary-card, .daily-photo-card, .daily-voice-card, .daily-chatgpt-import-card, .daily-food-tab-panel, .recipe-url-import-card, .recipe-voice-card";
const CONTROL_SELECTOR = "button, a, input, select, textarea, summary";

export function initializeHelpMode() {
    const button = document.getElementById("helpModeBtn");
    if (!button || button.dataset.bound === "true") return;
    button.dataset.bound = "true";

    const desktopHover = window.matchMedia("(min-width: 768px) and (hover: hover) and (pointer: fine)");
    let active = false;
    let currentTarget = null;
    let overlay;
    let tooltip;

    function ensureLayers() {
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.className = "help-highlight-overlay";
            overlay.setAttribute("aria-hidden", "true");
            document.body.append(overlay);
        }
        if (!tooltip) {
            tooltip = document.createElement("div");
            tooltip.className = "help-mode-tooltip";
            tooltip.id = "helpModeTooltip";
            tooltip.setAttribute("role", "status");
            tooltip.setAttribute("aria-live", "polite");
            document.body.append(tooltip);
        }
    }

    function getHeading(element) {
        const heading = element.querySelector(":scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > .summary-label, :scope > .section-heading h2, :scope > .section-heading h3, :scope > .management-card-heading h2, :scope > .management-card-heading h3, :scope > .goal-card-heading h2, :scope > .goal-card-heading h3, .card-header h2, .card-header h3");
        return heading?.textContent?.trim().replace(/\s+/g, " ") || "";
    }

    function controlLabel(element) {
        const id = element.id;
        if (id && EXPLANATIONS[id]) return EXPLANATIONS[id];
        if (element.getAttribute("aria-label")) return element.getAttribute("aria-label").trim();
        const linkedLabel = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
        if (linkedLabel?.textContent.trim()) return linkedLabel.textContent.trim().replace(/\s+/g, " ");
        if (element.tagName === "SUMMARY") return element.textContent.trim().replace(/\s+/g, " ");
        const visibleText = element.innerText?.trim().replace(/\s+/g, " ");
        if (visibleText) return visibleText;
        if (element.placeholder) return element.placeholder;
        return element.title || "Dit bedieningselement";
    }

    function resolveTarget(node) {
        if (!(node instanceof Element) || node.closest("#authBar")) return null;
        const control = node.closest(CONTROL_SELECTOR);
        if (control && control !== button) {
            const parentSection = control.closest(SECTION_SELECTOR);
            const context = parentSection ? getHeading(parentSection) : "";
            const label = controlLabel(control);
            const explicit = control.dataset.help || (control.id && EXPLANATIONS[control.id]);
            return { element: control, text: explicit || (context ? `${label}. Dit hoort bij ${context.toLowerCase()}.` : label) };
        }
        const section = node.closest(SECTION_SELECTOR);
        if (!section || section.hidden || section.closest("[hidden]")) return null;
        const classExplanation = [...section.classList].map(className => CLASS_EXPLANATIONS[className]).find(Boolean);
        const explicit = section.dataset.help || (section.id && EXPLANATIONS[section.id]) || classExplanation;
        const heading = getHeading(section);
        if (explicit) return { element: section, text: explicit };
        if (heading) return { element: section, text: `${heading}. Hier vind je de bijbehorende informatie en bediening.` };
        const label = section.getAttribute("aria-label") || section.getAttribute("aria-labelledby");
        if (label) return { element: section, text: section.getAttribute("aria-label") || document.getElementById(label)?.textContent?.trim() || "Uitleg van dit onderdeel." };
        return null;
    }

    function positionLayers() {
        if (!currentTarget || !overlay || !tooltip) return;
        const rect = currentTarget.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) { clearTarget(); return; }
        overlay.style.left = `${Math.max(0, rect.left - 3)}px`;
        overlay.style.top = `${Math.max(0, rect.top - 3)}px`;
        overlay.style.width = `${Math.min(window.innerWidth, rect.width + 6)}px`;
        overlay.style.height = `${Math.min(window.innerHeight, rect.height + 6)}px`;

        const tipRect = tooltip.getBoundingClientRect();
        const gap = 12;
        let left = rect.right + gap;
        if (left + tipRect.width > window.innerWidth - 12) left = rect.left - tipRect.width - gap;
        left = Math.max(12, Math.min(left, window.innerWidth - tipRect.width - 12));
        let top = rect.top;
        if (top + tipRect.height > window.innerHeight - 12) top = window.innerHeight - tipRect.height - 12;
        top = Math.max(12, top);
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
    }

    function clearTarget() {
        currentTarget = null;
        overlay?.classList.remove("is-visible");
        tooltip?.classList.remove("is-visible");
        tooltip?.replaceChildren();
    }

    function showTarget(target) {
        if (!target) { clearTarget(); return; }
        currentTarget = target.element;
        ensureLayers();
        tooltip.replaceChildren(document.createTextNode(target.text));
        overlay.classList.add("is-visible");
        tooltip.classList.add("is-visible");
        positionLayers();
    }

    function stop() {
        active = false;
        currentTarget = null;
        document.body.classList.remove("help-mode-active");
        button.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-label", "Uitlegmodus inschakelen");
        button.title = "Uitlegmodus inschakelen";
        clearTarget();
    }

    button.addEventListener("click", () => {
        if (!desktopHover.matches) return;
        active = !active;
        document.body.classList.toggle("help-mode-active", active);
        button.setAttribute("aria-pressed", String(active));
        button.setAttribute("aria-label", active ? "Uitlegmodus uitschakelen" : "Uitlegmodus inschakelen");
        button.title = active ? "Uitlegmodus uitschakelen" : "Uitlegmodus inschakelen";
        if (!active) clearTarget();
        else {
            ensureLayers();
            tooltip.textContent = "Beweeg over een onderdeel voor uitleg. Druk op Uitleg of Esc om te stoppen.";
            tooltip.classList.add("is-visible");
            tooltip.style.left = "50%";
            tooltip.style.top = "84px";
            tooltip.style.transform = "translateX(-50%)";
        }
    });

    document.addEventListener("pointerover", event => {
        if (!active || !(event.pointerType === "mouse" || event.pointerType === "pen")) return;
        const target = resolveTarget(event.target);
        if (target) {
            tooltip.style.transform = "none";
            showTarget(target);
        }
        else if (!event.target.closest?.("#helpModeBtn")) clearTarget();
    });
    document.addEventListener("pointermove", event => {
        if (active && currentTarget && (event.pointerType === "mouse" || event.pointerType === "pen")) positionLayers();
    });
    document.addEventListener("pointerout", event => {
        if (!active || !currentTarget) return;
        if (!event.relatedTarget || !currentTarget.contains(event.relatedTarget)) clearTarget();
    });
    document.addEventListener("keydown", event => { if (active && event.key === "Escape") stop(); });
    window.addEventListener("resize", () => { if (active) stop(); });
    window.addEventListener("scroll", () => { if (active && currentTarget) positionLayers(); }, true);
    desktopHover.addEventListener?.("change", event => { if (!event.matches && active) stop(); });
    window.addEventListener("auth-state-updated", stop);
}
