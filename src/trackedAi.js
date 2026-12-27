import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";
import { state } from "./state.js";
import { recordAiResult } from "./systemStatusStore.js";

export function trackedAiCallable(functions, name, options) {
    const call = httpsCallable(functions, name, options);
    return async payload => {
        const uid = state.currentUser?.uid;
        try {
            const result = await call(payload);
            recordAiResult(result.data?.costUsd, true, uid);
            return result;
        } catch (error) {
            recordAiResult(null, false, uid);
            throw error;
        }
    };
}
