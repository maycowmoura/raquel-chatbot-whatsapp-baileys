const fs = require('fs');
const { IGNORED_CONTACTS_FLAGS } = require('./config.js');

const AGENDA_FILE = './agenda.json';
let contactAgenda = {};

if (fs.existsSync(AGENDA_FILE)) {
    try {
        contactAgenda = JSON.parse(fs.readFileSync(AGENDA_FILE, 'utf-8'));
        console.log(`📂 Agenda carregada do disco (${Object.keys(contactAgenda).length} contatos).`);
    } catch (error) {
        console.error('⚠️ Erro ao ler agenda.json:', error.message);
    }
}

function saveAgenda() {
    try {
        fs.writeFileSync(AGENDA_FILE, JSON.stringify(contactAgenda, null, 2), 'utf-8');
    } catch (error) {
        console.error('⚠️ Erro ao salvar agenda.json:', error.message);
    }
}

// Receives contacts normalized by the adapters: [{ jid, name }]
function updateContactList(items) {
    if (!items || items.length === 0) return false;
    let changed = false;
    for (const entry of items) {
        if (entry.name && contactAgenda[entry.jid] !== entry.name) {
            contactAgenda[entry.jid] = entry.name;
            changed = true;
        }
    }
    if (changed) saveAgenda();
    return changed;
}

// Receives normalized history: { contacts, chats, progress, complete }
function processHistory({ contacts, chats, progress, complete }) {
    const percentage = progress !== null && progress !== undefined ? `${progress}%` : 'em andamento...';
    console.log(`📊 Sincronizando histórico: ${percentage} | Contatos: ${contacts?.length || 0} | Chats: ${chats || 0}`);

    updateContactList(contacts);

    if (complete) {
        console.log(`🎉 Sincronização concluída (100%)! Total na agenda: ${Object.keys(contactAgenda).length} contatos.`);
    }
}

function shouldIgnoreContact(jid) {
    const contact = contactAgenda[jid] ?? '';
    const phone = jid.split('@')[0];
    if (IGNORED_CONTACTS_FLAGS.some(flag => contact.includes(flag))) {
        return true;
    }

    const storage = global.GLOBAL_STORAGE;

    const tempIgnored = storage?.ignored_chats?.find(ignored => {
        const normalizedChatId = ignored.chatId.replace(/\D/g, '');
        if (normalizedChatId == phone || normalizedChatId == contact) {
            if (ignored.ignoreUntil && ignored.ignoreUntil >= Date.now()) {
                return true;
            }
        }
    });

    if (tempIgnored) {
        return true;
    }
}

module.exports = {
    contactAgenda,
    shouldIgnoreContact,
    updateContactList,
    processHistory
};
