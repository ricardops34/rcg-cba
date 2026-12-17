import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build de produção autocontido (docker/web.Dockerfile copia .next/standalone).
  output: "standalone",
  // Monorepo: o file tracing do standalone precisa partir da raiz do workspace.
  outputFileTracingRoot: path.join(__dirname, "../../"),
  allowedDevOrigins: ["rcgcba.bjsoft.com.br"],
  experimental: {
    // O proxy de /api/v1 corta o corpo em 10 MB por padrão — e corta calado:
    // a API recebe o arquivo truncado. A carga por arquivo aceita até 100 MB
    // (INTEGRACAO_CARGA_MAX_BYTES); a tela compacta antes de subir, mas um
    // arquivo grande passa de 10 MB mesmo compactado.
    proxyClientMaxBodySize: "100mb",
  },
  // Cadastro de Clientes mudou de módulo (Comercial → Cadastros) junto com a
  // URL; mantém de pé o que já estava salvo/compartilhado do caminho antigo.
  async redirects() {
    return [
      {
        source: "/comercial/clientes/:path*",
        destination: "/cadastros/clientes/:path*",
        permanent: true,
      },
      // Equipamentos de Comodato saiu de Cadastros para o Gerencial.
      {
        source: "/cadastros/equipamentos-comodato/:path*",
        destination: "/gerencial/equipamentos-comodato/:path*",
        permanent: true,
      },
      // Os envios automáticos viraram aba da tela de E-mail.
      {
        source: "/admin/resumo-email",
        destination: "/admin/email?aba=automaticos",
        permanent: true,
      },
      // Grupo Econômico virou aba da tela de Empresas.
      {
        source: "/admin/grupo-economico",
        destination: "/admin/empresas?aba=grupo",
        permanent: true,
      },
      // Entregas saiu do Comercial para o módulo Administrativo.
      {
        source: "/comercial/entregas/:path*",
        destination: "/administrativo/entregas/:path*",
        permanent: true,
      },
      // Sugestão de Compra saiu de Consultas para o Gerencial — inclusive as
      // notificações já gravadas, que guardam a rota antiga.
      {
        source: "/consultas/sugestao-compra/:path*",
        destination: "/gerencial/sugestao-compra/:path*",
        permanent: true,
      },
    ];
  },
  // O navegador precisa rechecar o service worker a cada visita; com cache
  // HTTP ele ficaria preso numa versão antiga.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
    ];
  },
  async rewrites() {
    const apiTarget = process.env.INTERNAL_API_URL ?? "http://api:3001";
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiTarget}/api/v1/:path*`,
      },
      {
        source: "/uploads/:path*",
        destination: `${apiTarget}/uploads/:path*`,
      },
    ];
  },
};

export default nextConfig;
