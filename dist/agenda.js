"use strict";
// =============================================================================
// agenda.ts — mapa de contatos (jid -> nome salvo), em agenda-*.json
// =============================================================================
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.contactAgenda = void 0;
exports.updateContactList = updateContactList;
exports.processHistory = processHistory;
exports.getContactName = getContactName;
exports.shouldIgnoreContact = shouldIgnoreContact;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const config_1 = require("./config");
const paths_1 = require("./paths");
const storage_1 = require("./storage");
const AGENDA_FILE = path_1.default.join(paths_1.PROJECT_ROOT, config_1.USE_BAILEYS ? 'agenda-baileys.json' : 'agenda-whatsappwebjs.json');
exports.contactAgenda = loadAgenda();
function loadAgenda() {
    if (!fs_1.default.existsSync(AGENDA_FILE))
        return {};
    try {
        const agenda = JSON.parse(fs_1.default.readFileSync(AGENDA_FILE, 'utf-8'));
        console.log(`📂 Agenda carregada (${Object.keys(agenda).length} contatos).`);
        return agenda;
    }
    catch (error) {
        console.error('⚠️ Erro ao ler agenda:', error.message);
        return {};
    }
}
function saveAgenda() {
    try {
        fs_1.default.writeFileSync(AGENDA_FILE, JSON.stringify(exports.contactAgenda, null, 2), 'utf-8');
    }
    catch (error) {
        console.error('⚠️ Erro ao salvar agenda:', error.message);
    }
}
/** Recebe contatos normalizados pelos adapters: [{ jid, name }]. Retorna true se algo mudou. */
function updateContactList(items) {
    if (!items || items.length === 0)
        return false;
    let changed = false;
    for (const entry of items) {
        if (entry.name && exports.contactAgenda[entry.jid] !== entry.name) {
            exports.contactAgenda[entry.jid] = entry.name;
            changed = true;
        }
    }
    if (changed)
        saveAgenda();
    return changed;
}
/** Recebe o histórico normalizado de um adapter. */
function processHistory({ contacts, chats, progress, complete }) {
    const percentage = progress !== null && progress !== undefined ? `${progress}%` : 'em andamento...';
    console.log(`📊 Sincronizando histórico: ${percentage} | Contatos: ${contacts?.length || 0} | Chats: ${chats || 0}`);
    updateContactList(contacts);
    if (complete) {
        console.log(`🎉 Sincronização concluída (100%)! Total na agenda: ${Object.keys(exports.contactAgenda).length} contatos.`);
    }
}
/** Procura o nome do contato tentando os sufixos de JID conhecidos. */
function getContactName(jid) {
    for (const suffix of ['', '@c.us', '@s.whatsapp.net', '@lid']) {
        const name = exports.contactAgenda[jid + suffix];
        if (name)
            return name;
    }
    return '';
}
/** true se o contato está na lista de ignorados (pelo nome ou pelo webhook). */
function shouldIgnoreContact(jid) {
    const name = getContactName(jid);
    if (config_1.IGNORED_CONTACTS_FLAGS.some(flag => name.includes(flag)))
        return true;
    const storage = (0, storage_1.getStorage)();
    if (typeof storage === 'string')
        return false;
    return storage.ignored_chats?.some(item => item.chatId.replace(/\D/g, '') === name && item.ignoreUntil >= Date.now()) ?? false;
}
