import { state } from "./state.js";
import { functions } from "./firebase.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";
import { trackedAiCallable } from "./trackedAi.js";
import { recordAgentRuns } from "./systemStatusStore.js";
import { openAgentRecipeInEditor } from "./recipes.js";

let initialized = false;
let lastDashboardUserId = "";
let proposals = [];
let scheduleConfig = {};
let filterGroups = [];
let draftFilterGroups = [];
let filtersLoaded = false;
let usingLocalFilterDefaults = false;
const categoryLabels = { ontbijt: "Ontbijt", lunch: "Lunch", diner: "Diner", tussendoor: "Tussendoor" };
const defaultFilterGroups = [
    { id: "gerecht", label: "Gerecht", options: [
        { id: "savory", label: "Hartig", instruction: "Het recept is een hartig gerecht en geen zoet gerecht." },
        { id: "sweet", label: "Zoet", instruction: "Het recept is zoet, bijvoorbeeld een zoet ontbijt, tussendoortje of dessert." }
    ] },
    { id: "maaltijd", label: "Maaltijd", options: [
        { id: "breakfast", label: "Ontbijt", instruction: "Geschikt als ontbijt." },
        { id: "lunch", label: "Lunch", instruction: "Geschikt als lunch." },
        { id: "dinner", label: "Diner", instruction: "Geschikt als diner." },
        { id: "snack", label: "Tussendoor", instruction: "Geschikt als tussendoortje." }
    ] },
    { id: "voedingsvoorkeur", label: "Voedingsvoorkeur", options: [
        { id: "lowCarb", label: "Koolhydraatarm", instruction: "Maximaal 30 gram koolhydraten per portie; geef in de voedingsschatting een realistische schatting." },
        { id: "highProtein", label: "Eiwitrijk", instruction: "Minimaal 25 gram eiwit per portie; geef in de voedingsschatting een realistische schatting." }
    ] },
    { id: "praktisch", label: "Praktisch", options: [
        { id: "quick", label: "Snel klaar", instruction: "Totale actieve voorbereiding en bereiding maximaal 30 minuten." },
        { id: "freezable", label: "Invriesbaar", instruction: "Recept is geschikt om na bereiding in te vriezen en later op te warmen; benoem relevante invries- of opwarminstructies." }
    ] },
    { id: "persoonlijk", label: "Persoonlijk", options: [
        { id: "tasteProfile", label: "Op basis van mijn smaakprofiel", defaultSelected: true, instruction: "Gebruik het meegeleverde smaakprofiel. Uitgesloten ingrediënten/groepen en rode keukens zijn harde uitsluitingen; favoriete ingrediënten/groepen en groene keukens zijn voorkeur; minder geliefde ingrediënten/groepen en oranje keukens zijn lagere voorkeur." }
    ] }
];

function callableError(error) {
    if (error?.code === "functions/unauthenticated") return "Log in om de receptenagent te gebruiken.";
    if (error?.code === "functions/not-found") return "De receptenagent is nog niet op Firebase gedeployed.";
    if (error?.code === "functions/failed-precondition") return error.message || "De AI-koppeling is niet goed ingesteld.";
    if (error?.code === "functions/resource-exhausted") return error.message || "De AI-dienst heeft tijdelijk een gebruikslimiet bereikt.";
    return error?.message || "Er ging iets mis. Probeer het opnieuw.";
}

function setStatus(id, message, error = false) {
    const element = document.getElementById(id);
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("is-error", error);
}

function selectedFilters(name) {
    return [...document.querySelectorAll(`input[name="${name}"]:checked`)].map(input => input.value);
}

function renderFilterControls(containerId, name, selectedIds = null) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.replaceChildren();
    const selected = selectedIds === null ? null : new Set(selectedIds);
    for (const group of filterGroups) {
        const fieldset = element("fieldset");
        const legend = element("legend", group.label);
        fieldset.append(legend);
        for (const option of group.options || []) {
            const label = element("label");
            label.title = option.instruction || "";
            const input = document.createElement("input");
            input.type = "checkbox";
            input.name = name;
            input.value = option.id;
            input.checked = selected ? selected.has(option.id) : Boolean(option.defaultSelected);
            const text = element("span", option.label);
            label.append(input, text);
            fieldset.append(label);
        }
        container.append(fieldset);
    }
    if (!filterGroups.length) container.append(element("p", "Er zijn geen filtervinkjes. Voeg er toe via Filters beheren.", "recipe-agent-empty-filters"));
}

function newFilterId(prefix) {
    return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

function renderFilterManager() {
    const list = document.getElementById("recipeAgentFilterGroupList");
    if (!list) return;
    list.replaceChildren();
    for (const group of draftFilterGroups) {
        const groupCard = element("section", "", "recipe-agent-filter-manager-group");
        groupCard.dataset.groupId = group.id;
        const groupHeading = element("div", "", "recipe-agent-filter-manager-heading");
        const groupNameLabel = element("label", "Groepsnaam");
        const groupName = document.createElement("input");
        groupName.type = "text";
        groupName.maxLength = 60;
        groupName.value = group.label;
        groupName.dataset.groupId = group.id;
        groupName.dataset.filterField = "group-label";
        groupNameLabel.append(groupName);
        const removeGroup = element("button", "Groep verwijderen", "secondary");
        removeGroup.type = "button";
        removeGroup.dataset.filterAction = "remove-group";
        removeGroup.dataset.groupId = group.id;
        groupHeading.append(groupNameLabel, removeGroup);
        groupCard.append(groupHeading);
        const options = element("div", "", "recipe-agent-filter-manager-options");
        for (const option of group.options || []) {
            const row = element("div", "", "recipe-agent-filter-manager-option");
            const labelField = element("label", "Naam vinkje");
            const labelInput = document.createElement("input");
            labelInput.type = "text";
            labelInput.maxLength = 60;
            labelInput.value = option.label;
            labelInput.dataset.groupId = group.id;
            labelInput.dataset.optionId = option.id;
            labelInput.dataset.filterField = "option-label";
            labelField.append(labelInput);
            const instructionField = element("label", "Wat moet de AI hiermee doen?");
            const instruction = document.createElement("textarea");
            instruction.rows = 2;
            instruction.maxLength = 700;
            instruction.value = option.instruction;
            instruction.dataset.groupId = group.id;
            instruction.dataset.optionId = option.id;
            instruction.dataset.filterField = "option-instruction";
            instructionField.append(instruction);
            const optionActions = element("div", "", "recipe-agent-filter-option-actions");
            const defaultLabel = element("label", "Standaard aanvinken");
            const defaultCheckbox = document.createElement("input");
            defaultCheckbox.type = "checkbox";
            defaultCheckbox.checked = Boolean(option.defaultSelected);
            defaultCheckbox.dataset.groupId = group.id;
            defaultCheckbox.dataset.optionId = option.id;
            defaultCheckbox.dataset.filterField = "option-default";
            defaultLabel.prepend(defaultCheckbox);
            const removeOption = element("button", "Vinkje verwijderen", "secondary");
            removeOption.type = "button";
            removeOption.dataset.filterAction = "remove-option";
            removeOption.dataset.groupId = group.id;
            removeOption.dataset.optionId = option.id;
            optionActions.append(defaultLabel, removeOption);
            row.append(labelField, instructionField, optionActions);
            options.append(row);
        }
        const addOption = element("button", "Vinkje toevoegen", "secondary");
        addOption.type = "button";
        addOption.dataset.filterAction = "add-option";
        addOption.dataset.groupId = group.id;
        groupCard.append(options, addOption);
        list.append(groupCard);
    }
    if (!draftFilterGroups.length) list.append(element("p", "Nog geen filtergroepen. Voeg een groep toe om vinkjes te kunnen maken.", "recipe-agent-filter-empty"));
}

function updateFilterDraft(target) {
    const group = draftFilterGroups.find(item => item.id === target.dataset.groupId);
    if (!group) return;
    if (target.dataset.filterField === "group-label") group.label = target.value;
    else {
        const option = group.options.find(item => item.id === target.dataset.optionId);
        if (!option) return;
        if (target.dataset.filterField === "option-label") option.label = target.value;
        if (target.dataset.filterField === "option-instruction") option.instruction = target.value;
        if (target.dataset.filterField === "option-default") option.defaultSelected = target.checked;
    }
}

function addFilterGroup() {
    draftFilterGroups.push({ id: newFilterId("group"), label: "Nieuwe groep", options: [] });
    renderFilterManager();
}

function addFilterOption(groupId) {
    const group = draftFilterGroups.find(item => item.id === groupId);
    if (!group) return;
    group.options.push({ id: newFilterId("filter"), label: "Nieuw vinkje", instruction: "Beschrijf wanneer de agent dit vinkje moet toepassen.", defaultSelected: false });
    renderFilterManager();
}

async function saveFilterGroups() {
    const button = document.getElementById("recipeAgentFiltersSave");
    const status = document.getElementById("recipeAgentFiltersStatus");
    const duplicateNames = new Set();
    for (const group of draftFilterGroups) {
        const groupLabel = group.label.trim().toLocaleLowerCase("nl-NL");
        if (!groupLabel || group.label.trim().length > 60) { setStatus("recipeAgentFiltersStatus", "Geef iedere filtergroep een naam van maximaal 60 tekens.", true); return; }
        if (duplicateNames.has(groupLabel)) { setStatus("recipeAgentFiltersStatus", "Gebruik voor iedere filtergroep een unieke naam.", true); return; }
        duplicateNames.add(groupLabel);
        const optionNames = new Set();
        for (const option of group.options) {
            const label = option.label.trim().toLocaleLowerCase("nl-NL");
            if (!label || option.label.trim().length > 60 || !option.instruction.trim() || option.instruction.trim().length > 700) {
                setStatus("recipeAgentFiltersStatus", "Vul per vinkje een naam en AI-instructie in (maximaal 700 tekens).", true); return;
            }
            if (optionNames.has(label)) { setStatus("recipeAgentFiltersStatus", `Gebruik binnen ‘${group.label}’ unieke namen voor de vinkjes.`, true); return; }
            optionNames.add(label);
        }
    }
    if (draftFilterGroups.length > 12 || draftFilterGroups.some(group => group.options.length > 20)) {
        setStatus("recipeAgentFiltersStatus", "Gebruik maximaal 12 groepen en 20 vinkjes per groep.", true); return;
    }
    button.disabled = true;
    status.textContent = "Filters opslaan…";
    status.classList.remove("is-error");
    try {
        const response = await httpsCallable(functions, "saveRecipeAgentFilters")({ filterGroups: draftFilterGroups });
        const previousRunFilters = selectedFilters("recipeAgentFilter");
        const previousScheduleFilters = selectedFilters("recipeAgentScheduleFilter");
        filterGroups = Array.isArray(response.data?.filterGroups) ? response.data.filterGroups : draftFilterGroups;
        usingLocalFilterDefaults = false;
        const validIds = new Set(filterGroups.flatMap(group => group.options.map(option => option.id)));
        scheduleConfig = { ...scheduleConfig, filters: (scheduleConfig.filters || []).filter(id => validIds.has(id)) };
        renderFilterControls("recipeAgentRunFilters", "recipeAgentFilter", previousRunFilters.filter(id => validIds.has(id)));
        renderFilterControls("recipeAgentScheduleFilters", "recipeAgentScheduleFilter", previousScheduleFilters.filter(id => validIds.has(id)));
        document.getElementById("recipeAgentFiltersDialog").close();
        setStatus("recipeAgentRunStatus", "Je filtergroepen en vinkjes zijn opgeslagen.");
    } catch (error) {
        console.error("Agentfilters opslaan is mislukt:", error);
        setStatus("recipeAgentFiltersStatus", callableError(error), true);
    } finally { button.disabled = false; }
}

function safeExternalUrl(value) {
    try {
        const url = new URL(value);
        return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
    } catch { return ""; }
}

function element(tag, text = "", className = "") {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function renderProposals() {
    const container = document.getElementById("recipeAgentProposals");
    const counter = document.getElementById("recipeAgentProposalCount");
    if (!container) return;
    container.replaceChildren();
    if (counter) counter.textContent = `${proposals.length} ${proposals.length === 1 ? "voorstel" : "voorstellen"}`;
    if (!proposals.length) {
        container.append(element("p", "Hier verschijnen recepten die de agent voor je vindt. Ze worden pas bewaard in Mijn recepten nadat jij ze toevoegt.", "recipe-agent-empty"));
        return;
    }
    for (const proposal of proposals) {
        const card = element("article", "", "recipe-agent-proposal-card");
        const imageUrl = safeExternalUrl(proposal.imageUrl);
        if (imageUrl) {
            const imageLink = element("a", "", "recipe-agent-proposal-image-link");
            imageLink.href = imageUrl;
            imageLink.target = "_blank";
            imageLink.rel = "noopener noreferrer";
            imageLink.setAttribute("aria-label", `Afbeelding van ${proposal.title} openen`);
            const image = element("img");
            image.src = imageUrl;
            image.alt = proposal.title ? `Afbeelding: ${proposal.title}` : "Receptafbeelding";
            image.loading = "lazy";
            image.referrerPolicy = "no-referrer";
            imageLink.append(image);
            card.append(imageLink);
        } else {
            const placeholder = element("div", "Afbeelding niet beschikbaar", "recipe-agent-image-placeholder");
            card.append(placeholder);
        }
        const body = element("div", "", "recipe-agent-proposal-body");
        const badges = element("div", "", "recipe-agent-badges");
        badges.append(element("span", "Voorstel", "recipe-agent-badge"));
        if (proposal.matchReason) badges.append(element("span", "Past bij jouw opdracht", "recipe-agent-match-badge"));
        body.append(badges, element("h4", proposal.title || "Receptvoorstel"));
        const sourceUrl = safeExternalUrl(proposal.sourceUrl);
        if (sourceUrl) {
            const source = element("a", proposal.sourceName ? `Bekijk bron · ${proposal.sourceName} ↗` : "Bekijk receptbron ↗", "recipe-agent-source-link");
            source.href = sourceUrl;
            source.target = "_blank";
            source.rel = "noopener noreferrer";
            body.append(source);
        } else body.append(element("span", "Bronlink niet gevonden", "recipe-agent-source-missing"));
        body.append(element("p", proposal.description || "", "recipe-agent-description"));
        const facts = element("div", "", "recipe-agent-facts");
        if (Number(proposal.prepMinutes) + Number(proposal.cookMinutes) > 0) facts.append(element("span", `◷ ${Number(proposal.prepMinutes) + Number(proposal.cookMinutes)} min`));
        if (Number(proposal.servings) > 0) facts.append(element("span", `${proposal.servings} porties`));
        if (proposal.category) facts.append(element("span", proposal.categoryLabel || categoryLabels[proposal.category] || proposal.category));
        body.append(facts);
        const nutrition = proposal.estimatedNutritionPerServing;
        if (nutrition && Number.isFinite(Number(nutrition.kcal)) && Number(nutrition.kcal) > 0) {
            body.append(element("p", `AI-schatting per portie: ±${Math.round(Number(nutrition.kcal))} kcal · KH ${Math.round(Number(nutrition.carbs) || 0)} g · eiwit ${Math.round(Number(nutrition.protein) || 0)} g · vet ${Math.round(Number(nutrition.fat) || 0)} g`, "recipe-agent-nutrition"));
        } else body.append(element("p", "Voedingswaarden worden berekend zodra je de ingrediënten in de recepteditor koppelt.", "recipe-agent-nutrition"));
        if (Array.isArray(proposal.reviewNotes) && proposal.reviewNotes.length) body.append(element("p", `Controleer: ${proposal.reviewNotes.join(" · ")}`, "recipe-agent-review-notes"));
        const actions = element("div", "", "recipe-agent-card-actions");
        const add = element("button", "Toevoegen aan mijn recepten", "primary");
        add.type = "button";
        add.addEventListener("click", async () => {
            add.disabled = true;
            add.textContent = "Recept openen…";
            try { await openAgentRecipeInEditor(proposal.id, proposal); }
            catch (error) {
                console.error("Agentvoorstel openen in de recepteditor is mislukt:", error);
                add.disabled = false;
                add.textContent = "Toevoegen aan mijn recepten";
                setStatus("recipeAgentRunStatus", callableError(error), true);
            }
        });
        const dismiss = element("button", "Afwijzen", "secondary");
        dismiss.type = "button";
        dismiss.addEventListener("click", () => { void dismissProposal(proposal.id); });
        actions.append(add, dismiss);
        body.append(actions);
        card.append(body);
        container.append(card);
    }
}

function renderSchedule(schedule = {}) {
    scheduleConfig = { ...schedule };
    const enabled = document.getElementById("recipeAgentScheduleEnabled");
    if (enabled) enabled.checked = Boolean(schedule.enabled);
    const dialogEnabled = document.getElementById("recipeAgentScheduleDialogEnabled");
    if (dialogEnabled) dialogEnabled.checked = Boolean(schedule.enabled);
    const dayLabels = { monday: "maandag", tuesday: "dinsdag", wednesday: "woensdag", thursday: "donderdag", friday: "vrijdag", saturday: "zaterdag", sunday: "zondag" };
    const summary = document.getElementById("recipeAgentScheduleSummary");
    if (summary) summary.textContent = schedule.enabled
        ? `Iedere ${dayLabels[schedule.dayOfWeek] || "zaterdag"} om ${schedule.time || "07:00"} · ${Number(schedule.count) || 10} voorstellen`
        : "Niet ingeschakeld";
    document.getElementById("recipeAgentSchedulePrompt").value = schedule.prompt || "Zoek nieuwe recepten die passen bij mijn voorkeuren.";
    document.getElementById("recipeAgentScheduleDay").value = schedule.dayOfWeek || "saturday";
    document.getElementById("recipeAgentScheduleTime").value = schedule.time || "07:00";
    document.getElementById("recipeAgentScheduleCount").value = String(schedule.count || 10);
    renderFilterControls("recipeAgentScheduleFilters", "recipeAgentScheduleFilter", Array.isArray(schedule.filters) ? schedule.filters : null);
}

async function loadDashboard() {
    const userId = state.currentUser?.uid || "";
    if (!userId) {
        lastDashboardUserId = "";
        proposals = [];
        filterGroups = [];
        filtersLoaded = false;
        usingLocalFilterDefaults = false;
        renderProposals();
        renderFilterControls("recipeAgentRunFilters", "recipeAgentFilter", []);
        renderSchedule({});
        return;
    }
    if (lastDashboardUserId === userId && document.getElementById("receptenAgent")?.dataset.loaded === "true") return;
    lastDashboardUserId = userId;
    setStatus("recipeAgentRunStatus", "Voorstellen laden…");
    try {
        const response = await httpsCallable(functions, "getRecipeAgentDashboard")();
        if (state.currentUser?.uid !== userId) return;
        proposals = Array.isArray(response.data?.proposals) ? response.data.proposals : [];
        usingLocalFilterDefaults = !Array.isArray(response.data?.filterGroups);
        filterGroups = Array.isArray(response.data?.filterGroups) ? response.data.filterGroups : structuredClone(defaultFilterGroups);
        filtersLoaded = true;
        renderProposals();
        renderFilterControls("recipeAgentRunFilters", "recipeAgentFilter");
        renderSchedule(response.data?.schedule || {});
        renderRuns(response.data?.recentRuns || []);
        recordAgentRuns(response.data?.recentRuns || [], userId);
        document.getElementById("receptenAgent").dataset.loaded = "true";
        setStatus("recipeAgentRunStatus", usingLocalFilterDefaults ? "Standaardfilters getoond. Eigen filterinstellingen werken nadat de nieuwste Firebase-functies zijn gedeployed." : "");
    } catch (error) {
        console.error("Agentvoorstellen laden is mislukt:", error);
        usingLocalFilterDefaults = true;
        filterGroups = structuredClone(defaultFilterGroups);
        filtersLoaded = true;
        renderFilterControls("recipeAgentRunFilters", "recipeAgentFilter");
        renderSchedule({});
        setStatus("recipeAgentRunStatus", callableError(error), true);
    }
}

function renderRuns(runs) {
    const list = document.getElementById("recipeAgentRunList");
    if (!list) return;
    list.replaceChildren();
    const latest = (Array.isArray(runs) ? runs : []).slice(0, 3);
    if (!latest.length) { list.hidden = true; return; }
    list.hidden = false;
    for (const run of latest) {
        const date = run.createdAt ? new Date(run.createdAt).toLocaleString("nl-NL", { dateStyle: "short", timeStyle: "short" }) : "";
        const status = run.status === "failed" ? `Mislukt: ${run.error || "onbekende fout"}` : `${Number(run.proposalCount) || 0} nieuwe ${Number(run.proposalCount) === 1 ? "suggestie" : "suggesties"}`;
        list.append(element("p", `${date} · ${status}`, run.status === "failed" ? "is-error" : ""));
    }
}

async function refreshDashboard() {
    lastDashboardUserId = "";
    await loadDashboard();
}

async function dismissProposal(id) {
    try {
        await httpsCallable(functions, "dismissRecipeAgentProposal")({ proposalId: id });
        proposals = proposals.filter(item => item.id !== id);
        renderProposals();
    } catch (error) {
        console.error("Receptvoorstel afwijzen is mislukt:", error);
        setStatus("recipeAgentRunStatus", callableError(error), true);
    }
}

function schedulePayload() {
    return {
        enabled: document.getElementById("recipeAgentScheduleDialogEnabled").checked,
        prompt: document.getElementById("recipeAgentSchedulePrompt").value.trim(),
        dayOfWeek: document.getElementById("recipeAgentScheduleDay").value,
        time: document.getElementById("recipeAgentScheduleTime").value || "07:00",
        count: Number(document.getElementById("recipeAgentScheduleCount").value) || 10,
        filters: selectedFilters("recipeAgentScheduleFilter")
    };
}

async function saveSchedule() {
    const button = document.getElementById("recipeAgentScheduleSave");
    const payload = schedulePayload();
    if (payload.enabled && payload.prompt.length < 5) {
        setStatus("recipeAgentScheduleDialogStatus", "Vul een korte zoekopdracht in of schakel de planning uit.", true);
        return;
    }
    button.disabled = true;
    setStatus("recipeAgentScheduleDialogStatus", "Planning opslaan…");
    try {
        await httpsCallable(functions, "saveRecipeAgentSchedule")(payload);
        renderSchedule(payload);
        document.getElementById("recipeAgentScheduleDialog").close();
        setStatus("recipeAgentScheduleStatus", payload.enabled ? "De opdracht is opgeslagen. De agent voert die op het ingestelde moment uit." : "De geplande opdracht is uitgeschakeld.");
    } catch (error) {
        console.error("Planning receptenagent opslaan is mislukt:", error);
        setStatus("recipeAgentScheduleDialogStatus", callableError(error), true);
    } finally { button.disabled = false; }
}

async function runNow() {
    if (!state.currentUser) { setStatus("recipeAgentRunStatus", "Log in om een receptenopdracht te starten.", true); return; }
    const prompt = document.getElementById("recipeAgentPrompt").value.trim();
    const count = Number(document.getElementById("recipeAgentCount").value) || 10;
    const filters = selectedFilters("recipeAgentFilter");
    const button = document.getElementById("recipeAgentRunNow");
    button.disabled = true;
    setStatus("recipeAgentRunStatus", "De agent zoekt recepten en controleert bronlinks en afbeeldingen. Dit kan even duren…");
    try {
        const result = await trackedAiCallable(functions, "runRecipeAgentNow", { timeout: 300000 })({ prompt, count, filters });
        if (state.currentUser) {
            await refreshDashboard();
            setStatus("recipeAgentRunStatus", `${Number(result.data?.proposalCount) || 0} voorstellen gevonden. Ze staan alleen op deze pagina; jij bepaalt wat naar Mijn recepten gaat.`);
        }
    } catch (error) {
        console.error("Receptenagent uitvoeren is mislukt:", error);
        setStatus("recipeAgentRunStatus", callableError(error), true);
    } finally { button.disabled = false; }
}

function bindControls() {
    document.getElementById("recipeAgentRunNow")?.addEventListener("click", runNow);
    document.getElementById("recipeAgentEditSchedule")?.addEventListener("click", () => {
        setStatus("recipeAgentScheduleDialogStatus", "");
        document.getElementById("recipeAgentScheduleDialog").showModal();
        window.lucide?.createIcons();
    });
    document.getElementById("recipeAgentScheduleClose")?.addEventListener("click", () => document.getElementById("recipeAgentScheduleDialog").close());
    document.getElementById("recipeAgentScheduleSave")?.addEventListener("click", saveSchedule);
    document.getElementById("recipeAgentManageFilters")?.addEventListener("click", () => {
        if (!state.currentUser || !filtersLoaded) {
            setStatus("recipeAgentRunStatus", state.currentUser ? "Je filters worden nog geladen. Probeer het zo nog eens." : "Log in om je filters te beheren.", true);
            return;
        }
        draftFilterGroups = structuredClone(filterGroups);
        setStatus("recipeAgentFiltersStatus", "");
        renderFilterManager();
        document.getElementById("recipeAgentFiltersDialog").showModal();
        window.lucide?.createIcons();
    });
    document.getElementById("recipeAgentFiltersClose")?.addEventListener("click", () => document.getElementById("recipeAgentFiltersDialog").close());
    document.getElementById("recipeAgentAddFilterGroup")?.addEventListener("click", addFilterGroup);
    document.getElementById("recipeAgentFiltersSave")?.addEventListener("click", saveFilterGroups);
    document.getElementById("recipeAgentFilterGroupList")?.addEventListener("input", event => {
        if (event.target.dataset.filterField && event.target.dataset.filterField !== "option-default") updateFilterDraft(event.target);
    });
    document.getElementById("recipeAgentFilterGroupList")?.addEventListener("change", event => {
        if (event.target.dataset.filterField === "option-default") updateFilterDraft(event.target);
    });
    document.getElementById("recipeAgentFilterGroupList")?.addEventListener("click", event => {
        const button = event.target.closest("button[data-filter-action]");
        if (!button) return;
        const { filterAction, groupId, optionId } = button.dataset;
        if (filterAction === "remove-group") draftFilterGroups = draftFilterGroups.filter(group => group.id !== groupId);
        if (filterAction === "remove-option") {
            const group = draftFilterGroups.find(item => item.id === groupId);
            if (group) group.options = group.options.filter(option => option.id !== optionId);
        }
        if (filterAction === "add-option") addFilterOption(groupId);
        else renderFilterManager();
    });
    document.getElementById("recipeAgentScheduleEnabled")?.addEventListener("change", event => {
        const payload = schedulePayload();
        if (event.currentTarget.checked) {
            document.getElementById("recipeAgentScheduleDialog").showModal();
            document.getElementById("recipeAgentScheduleDialogEnabled").checked = true;
        } else void (async () => {
            try {
                await httpsCallable(functions, "saveRecipeAgentSchedule")({ ...payload, enabled: false });
                renderSchedule({ ...payload, enabled: false });
                setStatus("recipeAgentScheduleStatus", "De geplande opdracht is uitgeschakeld.");
            } catch (error) {
                renderSchedule({ ...scheduleConfig, enabled: true });
                setStatus("recipeAgentScheduleStatus", callableError(error), true);
            }
        })();
    });
    document.getElementById("recipeAgentScheduleDialog")?.addEventListener("close", () => renderSchedule(scheduleConfig));
    document.getElementById("recipeAgentScheduleDialog")?.addEventListener("click", event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
    });
    document.getElementById("recipeAgentFiltersDialog")?.addEventListener("click", event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
    });
    window.addEventListener("receptenagent-opened", () => { void loadDashboard(); });
    window.addEventListener("auth-state-updated", () => {
        proposals = [];
        filterGroups = [];
        filtersLoaded = false;
        usingLocalFilterDefaults = false;
        renderProposals();
        renderFilterControls("recipeAgentRunFilters", "recipeAgentFilter", []);
        renderSchedule({});
        void refreshDashboard();
    });
    window.addEventListener("recipe-agent-proposal-saved", event => { void dismissProposal(event.detail?.proposalId); });
    if (state.currentUser) void loadDashboard();
}

export function initializeRecipeAgentUI() {
    if (initialized) return;
    initialized = true;
    bindControls();
}
