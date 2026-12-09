"use strict";
// =============================================================================
// storage.ts — estado recebido pelo webhook, lido por todo o projeto
// =============================================================================
// O webhook grava aqui o último POST; agenda.ts lê para saber quais contatos
// estão ignorados. Arquivo: global_storage.json (na raiz do projeto).
// =============================================================================
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getStorage = getStorage;
exports.setStorage = setStorage;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const paths_1 = require("./paths");
const STORAGE_FILE = path_1.default.join(paths_1.PROJECT_ROOT, 'global_storage.json');
function load() {
    try {
        return JSON.parse(fs_1.default.readFileSync(STORAGE_FILE, 'utf-8'));
    }
    catch {
        return {};
    }
}
let storage = load();
function getStorage() {
    return storage;
}
/** Grava o payload em memória e salva em global_storage.json. */
function setStorage(payload) {
    storage = payload;
    try {
        fs_1.default.writeFileSync(STORAGE_FILE, JSON.stringify(payload, null, 2), 'utf-8');
    }
    catch (error) {
        console.error('⚠️ Erro ao salvar global_storage.json:', error.message);
    }
}
