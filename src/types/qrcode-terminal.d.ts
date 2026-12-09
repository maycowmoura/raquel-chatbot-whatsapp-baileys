// O pacote qrcode-terminal não publica tipos; este shim declara o que usamos.

declare module 'qrcode-terminal' {
    export function generate(input: string, options?: { small?: boolean }): void;
}
