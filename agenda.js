const fs = require('fs');

const ARQUIVO_AGENDA = './agenda.json';
let agendaContatos = {};

if (fs.existsSync(ARQUIVO_AGENDA)) {
    try {
        agendaContatos = JSON.parse(fs.readFileSync(ARQUIVO_AGENDA, 'utf-8'));
        console.log(`📂 Agenda carregada do disco (${Object.keys(agendaContatos).length} contatos).`);
    } catch (erro) {
        console.error('⚠️ Erro ao ler agenda.json:', erro.message);
    }
}

function salvarAgenda() {
    try {
        fs.writeFileSync(ARQUIVO_AGENDA, JSON.stringify(agendaContatos, null, 2), 'utf-8');
    } catch (erro) {
        console.error('⚠️ Erro ao salvar agenda.json:', erro.message);
    }
}

function atualizarListaContatos(lista) {
    if (!lista || lista.length === 0) return false;
    let alterou = false;
    for (const item of lista) {
        if (item.name && agendaContatos[item.id] !== item.name) {
            agendaContatos[item.id] = item.name;
            alterou = true;
        }
    }
    if (alterou) salvarAgenda();
    return alterou;
}

function processarHistorico({ contacts, chats, progress, isLatest }) {
    const pct = progress !== null && progress !== undefined ? `${progress}%` : 'em andamento...';
    console.log(`📊 Sincronizando histórico: ${pct} | Contatos: ${contacts?.length || 0} | Chats: ${chats?.length || 0}`);

    atualizarListaContatos(contacts);

    if (isLatest || progress === 100) {
        console.log(`🎉 Sincronização concluída (100%)! Total na agenda: ${Object.keys(agendaContatos).length} contatos.`);
    }
}

module.exports = {
    agendaContatos,
    atualizarListaContatos,
    processarHistorico
};
