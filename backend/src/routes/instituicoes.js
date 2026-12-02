import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async.js';
import { validate, idParams, pagination, uuid } from '../lib/validate.js';
import { notFound, forbidden, badRequest } from '../lib/errors.js';
import { requireRole } from '../middlewares/auth.js';
import { listRows, getRow, updateRow, compact } from '../lib/query.js';
import { TABLES, COLUMNS, RPC, callRpc } from '../config/schema.js';

const router = Router();

const listQuery = pagination.extend({
  status: z.string().optional(),
  estado: z.string().length(2).toUpperCase().optional(),
  cidade: z.string().optional(),
  busca: z.string().optional(),
});

router.get('/', validate({ query: listQuery }), asyncHandler(async (req, res) => {
  const { status, estado, cidade, busca, limit, offset } = req.validQuery;
  const filters = { [COLUMNS.status]: status };
  if (!req.user.isAacd) filters.id = req.user.instituicaoId;
  const result = await listRows(req.db, TABLES.instituicoes, {
    filters, search: busca, searchColumns: [COLUMNS.nome],
    orderBy: COLUMNS.nome, ascending: true, limit, offset,
  });
  const data = await addInstitutionLocations(req.app.locals.supabase.admin(), result.data);
  const filtered = data.filter((item) => (!cidade || item.cidade === cidade) && (!estado || item.estado === estado));
  res.json({ ...result, data: filtered });
}));

function assertOwnInstitution(req, id) {
  if (!req.user.isAacd && id !== req.user.instituicaoId) throw forbidden('Acesso restrito à sua instituição');
}

async function getInstitutionLocations(admin, institutionIds) {
  const locations = new Map();
  if (!institutionIds.length) return locations;
  const { data: users, error } = await admin.from(TABLES.usuarios)
    .select(`${COLUMNS.usuarioAuthId},${COLUMNS.instituicaoId}`)
    .in(COLUMNS.instituicaoId, institutionIds);
  if (error) throw error;

  await Promise.all((users || []).map(async (user) => {
    const institutionId = user[COLUMNS.instituicaoId];
    if (!institutionId || locations.has(institutionId)) return;
    const { data, error: userError } = await admin.auth.admin.getUserById(user[COLUMNS.usuarioAuthId]);
    if (userError) throw userError;
    const metadata = data?.user?.user_metadata || {};
    if (metadata.cidade || metadata.estado) {
      locations.set(institutionId, { cidade: metadata.cidade || '', estado: metadata.estado || '' });
    }
  }));
  return locations;
}

async function addInstitutionLocations(admin, institutions) {
  const locations = await getInstitutionLocations(admin, institutions.map((item) => item.id));
  return institutions.map((item) => ({ ...item, ...(locations.get(item.id) || {}) }));
}

router.get('/:id', validate({ params: idParams }), asyncHandler(async (req, res) => {
  assertOwnInstitution(req, req.params.id);
  let row = await getRow(req.db, TABLES.instituicoes, req.params.id);
  if (!row) throw notFound('Instituição não encontrada');
  [row] = await addInstitutionLocations(req.app.locals.supabase.admin(), [row]);
  res.json(row);
}));

// Tela de Configurações: dados editáveis da instituição. Status muda apenas
// pelas RPCs da AACD.
const updateBody = z.object({
  nome: z.string().trim().min(2).max(200).optional(),
  cnpj: z.string().transform((v) => v.replace(/\D/g, '')).pipe(z.string().length(14, 'CNPJ deve ter 14 dígitos')).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  telefone: z.string().transform((v) => v.replace(/\D/g, '')).pipe(z.string().min(10).max(11)).optional(),
  cidade: z.string().trim().max(100).optional(),
  estado: z.string().trim().length(2).toUpperCase().optional(),
  responsavel: z.string().trim().max(200).optional(),
}).strict();

router.patch('/:id', validate({ params: idParams, body: updateBody }), asyncHandler(async (req, res) => {
  assertOwnInstitution(req, req.params.id);
  const { cidade, estado, ...changes } = compact(req.body);
  const savedLocation = {};
  if (!Object.keys(changes).length && cidade === undefined && estado === undefined) {
    throw badRequest('Nenhum campo para atualizar');
  }

  if (cidade !== undefined || estado !== undefined) {
    const admin = req.app.locals.supabase.admin();
    const { data: users, error: usersError } = await admin.from(TABLES.usuarios)
      .select(COLUMNS.usuarioAuthId)
      .eq(COLUMNS.instituicaoId, req.params.id);
    if (usersError) throw usersError;
    if (!users?.length) throw notFound('Usuário da instituição não encontrado');
    for (const user of users) {
      const { data, error: getUserError } = await admin.auth.admin.getUserById(user[COLUMNS.usuarioAuthId]);
      if (getUserError) throw getUserError;
      const currentMetadata = data?.user?.user_metadata || {};
      const { error } = await admin.auth.admin.updateUserById(user[COLUMNS.usuarioAuthId], {
        user_metadata: {
          ...currentMetadata,
          ...(cidade !== undefined && { cidade }),
          ...(estado !== undefined && { estado }),
        },
      });
      if (error) throw error;
      savedLocation.cidade = cidade ?? currentMetadata.cidade ?? '';
      savedLocation.estado = estado ?? currentMetadata.estado ?? '';
    }
  }

  if (!Object.keys(changes).length) {
    const row = await getRow(req.app.locals.supabase.admin(), TABLES.instituicoes, req.params.id);
    if (!row) throw notFound('Instituição não encontrada');
    return res.json({ ...row, ...savedLocation });
  }
  // A autorização já foi validada acima; o cliente administrativo evita que
  // uma RLS sem política de UPDATE bloqueie a edição da própria instituição.
  const row = await updateRow(req.app.locals.supabase.admin(), TABLES.instituicoes, req.params.id, changes);
  if (!row) throw notFound('Instituição não encontrada');
  res.json({ ...row, ...savedLocation });
}));

async function deleteWhere(db, table, column, values) {
  if (!values.length) return;
  const { error } = await db.from(table).delete().in(column, values);
  if (error) throw error;
}

router.delete('/:id', requireRole('aacd'), validate({ params: idParams }), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const instituicao = await getRow(req.app.locals.supabase.admin(), TABLES.instituicoes, id);
  if (!instituicao) throw notFound('Instituição não encontrada');

  const admin = req.app.locals.supabase.admin();

  const [{ data: mensagens }, { data: solicitacoes }, { data: impressoras }, { data: materiais }, { data: usuarios }] = await Promise.all([
    admin.from(TABLES.mensagens).select('id').eq(COLUMNS.instituicaoId, id),
    admin.from(TABLES.solicitacoes).select('id').eq(COLUMNS.instituicaoId, id),
    admin.from(TABLES.impressoras).select('id').eq(COLUMNS.instituicaoId, id),
    admin.from(TABLES.materiais).select('id').eq(COLUMNS.instituicaoId, id),
    admin.from(TABLES.usuarios).select(COLUMNS.usuarioAuthId).eq(COLUMNS.instituicaoId, id),
  ]);

  const mensagemIds = (mensagens || []).map((row) => row.id);
  const solicitacaoIds = (solicitacoes || []).map((row) => row.id);
  const impressoraIds = (impressoras || []).map((row) => row.id);
  const materialIds = (materiais || []).map((row) => row.id);
  const usuarioIds = (usuarios || []).map((row) => row[COLUMNS.usuarioAuthId]).filter(Boolean);

  let arquivos = [];
  if (mensagemIds.length || solicitacaoIds.length) {
    let query = admin.from(TABLES.arquivos).select(`${COLUMNS.caminhoStorage},${COLUMNS.mensagemId},${COLUMNS.solicitacaoId}`);
    if (mensagemIds.length && solicitacaoIds.length) {
      query = query.or(`${COLUMNS.mensagemId}.in.(${mensagemIds.join(',')}),${COLUMNS.solicitacaoId}.in.(${solicitacaoIds.join(',')})`);
    } else if (mensagemIds.length) {
      query = query.in(COLUMNS.mensagemId, mensagemIds);
    } else {
      query = query.in(COLUMNS.solicitacaoId, solicitacaoIds);
    }
    const { data, error } = await query;
    if (error) throw error;
    arquivos = data || [];
  }

  const storagePaths = arquivos.map((arquivo) => arquivo[COLUMNS.caminhoStorage]).filter(Boolean);
  if (storagePaths.length) {
    const { error } = await admin.storage.from('arquivos').remove(storagePaths);
    if (error) throw error;
  }

  await deleteWhere(admin, TABLES.arquivos, COLUMNS.mensagemId, mensagemIds);
  await deleteWhere(admin, TABLES.arquivos, COLUMNS.solicitacaoId, solicitacaoIds);
  await deleteWhere(admin, TABLES.itensSolicitacao, COLUMNS.solicitacaoId, solicitacaoIds);
  await deleteWhere(admin, TABLES.estoqueMovimentacoes, COLUMNS.materialId, materialIds);
  await deleteWhere(admin, TABLES.impressoraMateriais, COLUMNS.impressoraId, impressoraIds);
  await deleteWhere(admin, TABLES.impressoraMateriais, COLUMNS.materialId, materialIds);
  await deleteWhere(admin, TABLES.mensagens, COLUMNS.instituicaoId, [id]);
  await deleteWhere(admin, TABLES.solicitacoes, COLUMNS.instituicaoId, [id]);
  await deleteWhere(admin, TABLES.impressoras, COLUMNS.instituicaoId, [id]);
  await deleteWhere(admin, TABLES.materiais, COLUMNS.instituicaoId, [id]);
  await deleteWhere(admin, TABLES.usuarios, COLUMNS.instituicaoId, [id]);

  if (admin.auth?.admin?.deleteUser) {
    for (const usuarioId of usuarioIds) {
      const { error } = await admin.auth.admin.deleteUser(usuarioId);
      if (error) throw error;
    }
  }

  const { error } = await admin.from(TABLES.instituicoes).delete().eq('id', id);
  if (error) throw error;
  res.status(204).end();
}));

// ---- Decisões da AACD (RPCs) -------------------------------------------

/**
 * Cria (convite por e-mail) a conta Auth da instituição e vincula ao
 * cadastro aprovado. Operação de servidor: usa service_role.
 */
async function provisionarAcesso(supabase, instituicaoId, email) {
  const admin = supabase.admin();
  if (admin.auth?.admin?.listUsers) {
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) throw error;
    const existente = data?.users?.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (existente) {
      await callRpc(admin, RPC.vincularUsuarioInstituicao, { usuarioId: existente.id, instituicaoId });
      return { status: 'acesso_liberado', usuario_id: existente.id, email };
    }
  }

  const { data, error } = await admin.auth.admin.inviteUserByEmail(email);
  if (error) throw error;
  await callRpc(admin, RPC.vincularUsuarioInstituicao, { usuarioId: data.user.id, instituicaoId });
  return { usuario_id: data.user.id, email };
}

router.post('/:id/aprovar', requireRole('aacd'), validate({ params: idParams }), asyncHandler(async (req, res) => {
  const { id } = req.params;
  await callRpc(req.db, RPC.aprovarInstituicao, { id });

  const inst = await getRow(req.db, TABLES.instituicoes, id);
  const email = inst?.[COLUMNS.instituicaoEmail];
  let acesso;
  try {
    acesso = email
      ? { status: 'convite_enviado', ...(await provisionarAcesso(req.app.locals.supabase, id, email)) }
      : { status: 'pendente', motivo: 'Instituição sem e-mail cadastrado' };
  } catch (err) {
    // A aprovação já foi gravada; o acesso pode ser refeito em /vincular-usuario.
    acesso = { status: 'falhou', motivo: err.message };
  }
  res.json({ instituicao: inst, acesso });
}));

router.post('/:id/vincular-usuario', requireRole('aacd'), validate({
  params: idParams,
  body: z.object({ email: z.string().trim().toLowerCase().email().optional(), usuario_id: uuid.optional() })
    .refine((b) => b.email || b.usuario_id, 'Informe email ou usuario_id'),
}), asyncHandler(async (req, res) => {
  const { id } = req.params;
  const inst = await getRow(req.db, TABLES.instituicoes, id);
  if (!inst) throw notFound('Instituição não encontrada');
  if (req.body.usuario_id) {
    await callRpc(req.app.locals.supabase.admin(), RPC.vincularUsuarioInstituicao, { usuarioId: req.body.usuario_id, instituicaoId: id });
    return res.json({ status: 'vinculado', usuario_id: req.body.usuario_id });
  }
  res.json({ status: 'convite_enviado', ...(await provisionarAcesso(req.app.locals.supabase, id, req.body.email)) });
}));

for (const [path, rpc] of [['rejeitar', RPC.rejeitarInstituicao], ['desativar', RPC.desativarInstituicao]]) {
  router.post(`/:id/${path}`, requireRole('aacd'), validate({ params: idParams }), asyncHandler(async (req, res) => {
    await callRpc(req.db, rpc, { id: req.params.id });
    res.json(await getRow(req.db, TABLES.instituicoes, req.params.id));
  }));
}

export default router;
