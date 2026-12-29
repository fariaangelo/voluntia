import { rota, HttpError } from "@/server/http";
import { exigirUsuario } from "@/server/auth/session";
import { ehAdmin } from "@/server/auth/permissoes";
import { registrarAuditoria } from "@/server/audit";
import { gerarBackupSql, restaurarBackupSql, LIMITE_BACKUP_BYTES } from "@/server/services/backup.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Download do backup completo do banco (SQL). Só o ADMIN; arquivo temporário é apagado após a leitura.
export const GET = rota(async () => {
  const ctx = await exigirUsuario();
  if (!ehAdmin(ctx)) throw new HttpError(403, "Só o administrador pode baixar backups.");
  const { nome, conteudo } = await gerarBackupSql();
  return new Response(new Uint8Array(conteudo), {
    headers: {
      "Content-Type": "application/sql; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Content-Length": String(conteudo.length),
      "Cache-Control": "no-store",
    },
  });
});

// Restauração do backup completo (SQL). Exige ADMIN e confirmação explícita.
export const POST = rota(async (req: Request) => {
  const ctx = await exigirUsuario();
  if (!ehAdmin(ctx)) throw new HttpError(403, "Só o administrador pode restaurar backups.");
  if (req.headers.get("x-confirmar-restauracao") !== "RESTAURAR")
    throw new HttpError(400, 'Digite "RESTAURAR" para confirmar a restauração.');
  const tamanho = Number(req.headers.get("content-length") ?? 0);
  if (tamanho > LIMITE_BACKUP_BYTES)
    throw new HttpError(413, "Arquivo de backup muito grande (limite de 200 MB).");
  const conteudo = Buffer.from(await req.arrayBuffer());
  await restaurarBackupSql(conteudo);
  await registrarAuditoria({
    usuarioId: ctx.id, entidade: "Backup", entidadeId: "restauracao", acao: "RESTAURAR",
    detalhes: { bytes: conteudo.length },
  }).catch(() => {});
  return Response.json({ ok: true });
});
