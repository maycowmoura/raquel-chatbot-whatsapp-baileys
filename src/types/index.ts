// =============================================================================
// Tipos compartilhados por todo o projeto
// =============================================================================
// `NormalizedMessage` é o formato que OS DOIS adapters produzem — ver
// API_WHATSAPP.md. O resto é o contrato entre index.ts e os adapters.
// =============================================================================

/** Tipo de conteúdo de uma mensagem normalizada. */
export type MediaType =
    | 'texto'
    | 'audio'
    | 'imagem'
    | 'video'
    | 'documento'
    | 'figurinha'
    | 'outro';
/** Chave serializável da mensagem (suficiente para marcar como lida / citar). */
export interface MessageKey {
    id: string;
    remoteJid?: string | null;
    fromMe?: boolean | null;
    participant?: string | null;
    remoteJidAlt?: string | null;
}

/** Mensagem normalizada: os adapters transformam a mensagem nativa nestes campos. */
export interface NormalizedMessage {
    id: string;
    /** Chave serializável (sem referência ao objeto nativo da biblioteca). */
    key: MessageKey;
    jid: string;
    sender: string;
    fromMe: boolean;
    name: string;
    text: string;
    caption: string | null;
    type: MediaType;
    /** Mídia em data URL (`data:...;base64,...`), quando aplicável. */
    media: string | null;
    /** Tamanho da mídia em bytes, quando aplicável. */
    mediaSize: number | null;
    /** true apenas para mensagens em tempo real (ignora backlog). */
    isRealtime: boolean;
    timestamp: number;
}

/** Formato de mensagens que a api espera receber. */
export type ApiMessages = Array<{
    type: 'text'
    text: string;
} | {
    type: 'media'
    media: string;
}>

export interface ApiRequestBody {
    sender: string;
    messages: ApiMessages;
}

/** Contato normalizado vindo dos adapters. */
export interface Contact {
    jid: string;
    name: string;
}

/** Payload do evento `history`. */
export interface HistoryPayload {
    contacts: Contact[];
    chats: number;
    progress: number | null;
    complete: boolean;
}

/** InformaÃ§Ã£o passada no evento `disconnected`. */
export interface DisconnectInfo {
    reason: string;
    code?: number;
    /** true quando a sessÃ£o foi encerrada/bloqueada (nÃ£o deve reconectar). */
    ended: boolean;
}

/** Eventos que um adapter pode emitir â€” ver API_WHATSAPP.md. */
export interface ConnectorEvents {
    connecting?(): void;
    connected?(): void;
    disconnected?(info: DisconnectInfo): void;
    qr?(qrCode: string): void;
    pairingCode?(code: string): void;
    history?(payload: HistoryPayload): void;
    contacts?(contacts: Contact[]): void;
    messages?(messages: NormalizedMessage[]): void | Promise<void>;
    backlog?(messages: NormalizedMessage[]): void | Promise<void>;
}

/** OpÃ§Ãµes de `connect`. */
export interface ConnectOptions {
    /** Chamado sÃ³ quando a sessÃ£o ainda nÃ£o estÃ¡ pareada; devolve o nÂº internacional (ex: 5511999999999). */
    requestPhoneNumber?: () => string | Promise<string>;
    events?: ConnectorEvents;
}

/**
 * Contrato que todo adapter implementa (baileys.ts / whatsapp-web.ts).
 * `connection` Ã© opaco: cada adapter sabe o que fazer com ele.
 */
export interface Connector {
    connect(options: ConnectOptions): Promise<unknown>;
    sendMessage(connection: unknown, jid: string, text: string, options?: { quoting?: NormalizedMessage }): Promise<unknown>;
    markAsRead(connection: unknown, messages: NormalizedMessage[]): Promise<void>;
    startTyping(connection: unknown, jid: string): Promise<void>;
    stopTyping(connection: unknown, jid: string): Promise<void>;
    wait(ms: number): Promise<void>;
    disconnect(connection: unknown): void | Promise<void>;
}


