import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { env } from "@/lib/env";
import { HttpError } from "@/server/http";

export const LIMITE_BACKUP_BYTES = 200 * 1024 * 1024;

// Separa a DATABASE_URL em variáveis PG* para não expor a senha nos argumentos do processo.
function conexaoPg(): NodeJS.ProcessEnv {
  const url = new URL(env().DATABASE_URL);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
    throw new HttpError(500, "DATABASE_URL inválida para backup.");
  const envPg: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, "")),
  };
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode) envPg.PGSSLMODE = sslmode;
  return envPg;
}

function executar(bin: string, args: string[], envPg: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const processo = spawn(bin, args, { env: envPg, stdio: ["ignore", "ignore", "pipe"] });
    let erro = "";
    processo.stderr.on("data", (d: Buffer) => { erro += d.toString("utf8"); });
    processo.on("error", (e) => {
      console.error(`[backup] falha ao executar ${bin}:`, e);
      reject(new HttpError(500, `Não foi possível executar ${bin} no servidor.`));
    });
    processo.on("close", (codigo) => {
      if (codigo === 0) resolve();
      else {
        console.error(`[backup] ${bin} saiu com código ${codigo}:`, erro.trim().slice(-800));
        reject(new HttpError(500, `Falha ao ${bin === "pg_dump" ? "gerar" : "restaurar"} o backup.`));
      }
    });
  });
}

// Gera o dump SQL completo em arquivo temporário, lê para memória e apaga o arquivo em seguida.
export async function gerarBackupSql(): Promise<{ nome: string; conteudo: Buffer }> {
  const dir = await mkdtemp(path.join(tmpdir(), "voluntia-backup-"));
  const arquivo = path.join(dir, "backup.sql");
  try {
    await executar("pg_dump", [
      "--format=plain",
      "--no-owner",
      "--no-privileges",
      "--clean",
      "--if-exists",
      "--encoding=UTF8",
      "--file", arquivo,
    ], conexaoPg());
    const conteudo = await readFile(arquivo);
    const agora = new Date();
    const carimbo = agora.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    return { nome: `voluntia-backup-${carimbo}.sql`, conteudo };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Restaura um dump SQL completo: limpa o schema public e recria tudo na mesma transação.
export async function restaurarBackupSql(conteudo: Buffer): Promise<void> {
  if (!conteudo.length) throw new HttpError(400, "Envie o arquivo .sql do backup.");
  if (conteudo.length > LIMITE_BACKUP_BYTES)
    throw new HttpError(413, "Arquivo de backup muito grande (limite de 200 MB).");
  const inicio = conteudo.subarray(0, 4096).toString("utf8");
  if (!inicio.includes("PostgreSQL database dump"))
    throw new HttpError(400, "Arquivo inválido: envie um backup .sql gerado pelo Voluntia.");

  const dir = await mkdtemp(path.join(tmpdir(), "voluntia-restore-"));
  const arquivo = path.join(dir, "restore.sql");
  try {
    const cabecalho = "SET lock_timeout = '10s';\nDROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public;\n";
    // pg_dump 18 inclui transaction_timeout, que não existe em PostgreSQL 16/17.
    const sql = conteudo.toString("utf8").replace(/^SET transaction_timeout = 0;\r?\n/gm, "");
    await writeFile(arquivo, Buffer.concat([Buffer.from(cabecalho, "utf8"), Buffer.from(sql, "utf8")]));
    await executar("psql", [
      "--no-psqlrc",
      "--quiet",
      "--single-transaction",
      "--set=ON_ERROR_STOP=1",
      "--file", arquivo,
    ], conexaoPg());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
