const fs = require('fs');
const { IGNORED_CONTACTS_FLAGS, USE_BAILEYS } = require('./config.js');

const AGENDA_FILE = USE_BAILEYS ? './agenda-baileys.json' : './agenda-whatsappwebjs.json';
let contactAgenda = {};

if (fs.existsSync(AGENDA_FILE)) {
    try {
        contactAgenda = JSON.parse(fs.readFileSync(AGENDA_FILE, 'utf-8'));
        console.log(`📂 Agenda carregada (${Object.keys(contactAgenda).length} contatos).`);
    } catch (error) {
        console.error('⚠️ Erro ao ler agenda:', error.message);
    }
}

function saveAgenda() {
    try {
        fs.writeFileSync(AGENDA_FILE, JSON.stringify(contactAgenda, null, 2), 'utf-8');
    } catch (error) {
        console.error('⚠️ Erro ao salvar agenda:', error.message);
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

function getContactName(message) {
    for (const jid of [message?.sender, message?.jid]) {
        const number = String(jid || '').split('@')[0];
        if (!number || number === 'undefined') continue;

        for (const suffix of ['c.us', 's.whatsapp.net', 'lid']) {
            const name = contactAgenda[`${number}@${suffix}`];
            if (name) return name;
        }
    }
    return '';
}

function shouldIgnoreContact(messageOrJid) {
    const message = typeof messageOrJid === 'string' ? { jid: messageOrJid, sender: messageOrJid } : messageOrJid;
    const name = getContactName(message);

    if (IGNORED_CONTACTS_FLAGS.some(flag => name.includes(flag))) return true;

    for (const jid of [message?.jid, message?.sender].filter(Boolean)) {
        const phone = String(jid).split('@')[0];
        const ignored = global.GLOBAL_STORAGE?.ignored_chats?.find(item => {
            const id = item.chatId.replace(/\D/g, '');
            return (id == phone || id == name) && item.ignoreUntil >= Date.now();
        });
        if (ignored) return true;
    }
}

module.exports = {
    contactAgenda,
    shouldIgnoreContact,
    getContactName,
    updateContactList,
    processHistory
};
