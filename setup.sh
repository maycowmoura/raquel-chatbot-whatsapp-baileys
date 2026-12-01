#!/data/data/com.termux/files/usr/bin/bash

# Encerra o script se algum comando falhar
set -e

# Cores para deixar o terminal legível
VERDE='\033[0;32m'
AMARELO='\033[1;33m'
AZUL='\033[0;34m'
NC='\033[0m'

echo -e "${AZUL}====================================================${NC}"
echo -e "${AZUL}   🚀 Instalador Automático - Bot WhatsApp Baileys  ${NC}"
echo -e "${AZUL}====================================================${NC}\n"

# 1. Evita que o Android suspenda o Termux durante a instalação
termux-wake-lock || true

# 2. Atualiza pacotes e instala dependências do sistema
echo -e "${AMARELO}[1/6] Atualizando Termux e instalando Node.js, Git, SSH e SFTP...${NC}"
pkg update -y && pkg upgrade -y
pkg install -y nodejs git openssh openssh-sftp-server

# 3. Configura o SSH caso ainda não tenha sido configurado
echo -e "\n${AMARELO}[2/6] Configurando acesso remoto (SSH)...${NC}"
if [ ! -f "$HOME/.ssh/authorized_keys" ] && [ ! -f "$PREFIX/etc/ssh/ssh_host_ed25519_key" ]; then
    ssh-keygen -A
fi

echo -e "${VERDE}Crie uma senha para acessar o Termux pelo PC via SSH/VS Code:${NC}"
passwd

# Inicia o servidor SSH se não estiver rodando
if ! pgrep -x "sshd" > /dev/null; then
    sshd
fi

# 4. Clona ou atualiza o repositório do GitHub
echo -e "\n${AMARELO}[3/6] Configurando o código do projeto...${NC}"
REPO_URL="https://github.com/maycowmoura/raquel-chatbot-whatsapp-baileys.git"
PASTA_PROJETO="$HOME/bot-baileys"

# Se você passar o link do repo como argumento ao rodar o script, ele usa o link passado
if [ -n "$1" ]; then
    REPO_URL="$1"
fi

if [ -d "$PASTA_PROJETO/.git" ]; then
    echo "Repositório já existe. Atualizando código (git pull)..."
    cd "$PASTA_PROJETO"
    git pull
else
    echo "Clonando repositório..."
    git clone "$REPO_URL" "$PASTA_PROJETO"
    cd "$PASTA_PROJETO"
fi

# 5. Instala dependências do Node.js e PM2
echo -e "\n${AMARELO}[4/6] Instalando dependências do Baileys e PM2...${NC}"
if [ ! -f "package.json" ]; then
    npm init -y
    npm install @whiskeysockets/baileys pino qrcode-terminal
else
    npm install
fi

npm install -g pm2

# 6. Exibe o resumo de conexão para o PC e instruções finais
USUARIO=$(whoami)
IP_LOCAL=$(ifconfig 2>/dev/null | grep -A 1 'wlan0' | grep 'inet ' | awk '{print $2}')

echo -e "\n${VERDE}====================================================${NC}"
echo -e "${VERDE}✅ INSTALAÇÃO CONCLUÍDA COM SUCESSO!${NC}"
echo -e "${VERDE}====================================================${NC}"
echo -e "\n📡 ${AZUL}Dados para conectar pelo PC (SSH / VS Code):${NC}"
echo -e "   • Host/IP:  ${AMARELO}${IP_LOCAL:-Verifique com 'ifconfig'}${NC}"
echo -e "   • Porta:    ${AMARELO}8022${NC}"
echo -e "   • Usuário:  ${AMARELO}${USUARIO}${NC}"
echo -e "   • Comando:  ${VERDE}ssh -p 8022 ${USUARIO}@${IP_LOCAL}${NC}"

echo -e "\n📱 ${AZUL}Próximos passos:${NC}"
echo -e "   1. Puxe a barra de notificações do Android e garanta que o ${AMARELO}Wake Lock${NC} está ativo."
echo -e "   2. Rode ${VERDE}cd ~/bot-baileys && node index.js${NC} para escanear o QR Code pela primeira vez."
echo -e "   3. Depois de conectar, aperte ${AMARELO}Ctrl+C${NC} e rode:"
echo -e "      ${VERDE}pm2 start index.js --name bot-baileys && pm2 save${NC}\n"
