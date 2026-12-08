// =============================================================================
// memoria.js — estado compartilhado entre os adapters e a fila
// =============================================================================
// Guarda:
//   - seenIds: mensagens já processadas (evita resposta duplicada em replay).
//   - botIds:  mensagens que o PRÓPRIO bot enviou. Serve pra diferenciar uma
//              resposta do bot de uma mensagem de humano em outro dispositivo:
//              as duas chegam como `fromMe`, mas só a do humano não está aqui.
//
// Persistido em memoria.json com escrita debounced pra não pesar no Termux.
// =============================================================================
const fs = require('fs');
const path = require('path');

const MEMORIA_FILE = path.join(__dirname, 'memoria.json');
const MAX_IDS = 5000;
const SAVE_DEBOUNCE_MS = 2000;

let seenIds = new Set();
let botIds = new Set();
let saveTimer = null;

function load() {
    if (!fs.existsSync(MEMORIA_FILE)) return;
    try {
        const data = JSON.parse(fs.readFileSync(MEMORIA_FILE, 'utf-8'));
        if (Array.isArray(data.seenIds)) seenIds = new Set(data.seenIds.slice(-MAX_IDS));
        if (Array.isArray(data.botIds)) botIds = new Set(data.botIds.slice(-MAX_IDS));
        console.log(`🧠 Memória carregada (${seenIds.size} vistas, ${botIds.size} enviadas pelo bot).`);
    } catch (error) {
        console.error('⚠️ Erro ao ler memoria.json:', error.message);
    }
}

function save() {
    try {
        const data = {
            seenIds: [...seenIds].slice(-MAX_IDS),
            botIds: [...botIds].slice(-MAX_IDS)
        };
        fs.writeFileSync(MEMORIA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    } catch (error) {
        console.error('⚠️ Erro ao salvar memoria.json:', error.message);
    }
}

function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        save();
    }, SAVE_DEBOUNCE_MS);
}

// Grava agora (usado no encerramento do processo).
function flush() {
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }
    save();
}

function limitar(ids) {
    if (ids.size <= MAX_IDS) return;
    const excess = ids.size - MAX_IDS;
    let removidas = 0;
    // Set preserva a ordem de inserção: remove as mais antigas primeiro.
    for (const value of ids) {
        if (removidas++ >= excess) break;
        ids.delete(value);
    }
}

function jaProcessada(id) {
    return !!id && seenIds.has(id);
}

function marcarProcessada(id) {
    if (!id || seenIds.has(id)) return;
    seenIds.add(id);
    limitar(seenIds);
    scheduleSave();
}

function marcarTodas(messages) {
    for (const message of messages || []) marcarProcessada(message.id);
}

function marcarEnviada(id) {
    if (!id || botIds.has(id)) return;
    botIds.add(id);
    limitar(botIds);
    scheduleSave();
}

function foiEnviadaPeloBot(id) {
    return !!id && botIds.has(id);
}

process.on('exit', () => {
    if (saveTimer) save();
});

load();

module.exports = {
    jaProcessada,
    marcarProcessada,
    marcarTodas,
    marcarEnviada,
    foiEnviadaPeloBot,
    flush
};
