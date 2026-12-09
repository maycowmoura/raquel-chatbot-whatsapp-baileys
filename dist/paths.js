"use strict";
// Caminhos fixos do projeto, ancorados na pasta raiz (não no cwd).
// Vale tanto rodando o código de src/ quanto o compilado em dist/.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PROJECT_ROOT = void 0;
const path_1 = __importDefault(require("path"));
exports.PROJECT_ROOT = path_1.default.resolve(__dirname, '..');
