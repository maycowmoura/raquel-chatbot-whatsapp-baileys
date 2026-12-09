// Caminhos fixos do projeto, ancorados na pasta raiz (não no cwd).
// Vale tanto rodando o código de src/ quanto o compilado em dist/.

import path from 'path';

export const PROJECT_ROOT = path.resolve(__dirname, '..');
