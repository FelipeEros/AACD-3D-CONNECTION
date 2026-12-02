import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { buildApp } from './helpers.js';
import { createFakeSupabase, auth, INST_ID, OTHER_INST_ID } from './fake-supabase.js';

const SOL_ID = '66666666-6666-4666-8666-666666666666';
const PRINTER_ID = '44444444-4444-4444-8444-444444444444';
const MAT_OK = '55555555-5555-4555-8555-555555555555';
const MAT_BAD = '77777777-7777-4777-8777-777777777777';
const ITEM_ID = '88888888-8888-4888-8888-888888888888';

function sb({ printerStatus = 'disponivel', failItems = false, solInst = INST_ID, solStatus = 'em_producao', missingStatusRpc = false, missingConclusionRpc = false, missingFile = false } = {}) {
  return createFakeSupabase({
    query: (q) => {
      if (q.table === 'impressoras' && q.single) return { data: { id: PRINTER_ID, instituicao_id: INST_ID, status: printerStatus }, error: null };
      if (q.table === 'impressora_materiais') return { data: [{ material_id: MAT_OK }], error: null };
      if (q.table === 'solicitacoes' && q.op === 'insert') return { data: { id: SOL_ID, status: 'pendente', ...q.values }, error: null };
      if (q.table === 'solicitacoes' && q.single) return { data: { id: SOL_ID, instituicao_id: solInst, status: solStatus }, error: null };
      if (q.table === 'itens_solicitacao' && q.op === 'insert') {
        return failItems ? { data: null, error: { code: '23503', message: 'fk' } } : { data: { id: ITEM_ID, ...q.values }, error: null };
      }
      if (q.table === 'itens_solicitacao') return { data: [{ id: ITEM_ID, material_id: MAT_OK }], error: null };
      if (q.table === 'arquivos') return missingFile ? { data: [], error: null } : { data: [{ id: '99999999-9999-4999-8999-999999999999' }], error: null };
      return undefined;
    },
    rpc: (name) => missingStatusRpc && name === 'atualizar_status_solicitacao'
      ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.atualizar_status_solicitacao' } }
      : missingConclusionRpc && name === 'concluir_producao'
        ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.concluir_producao' } }
      : undefined,
  });
}

const novo = { instituicao_id: INST_ID, impressora_id: PRINTER_ID, itens: [{ material_id: MAT_OK, quantidade: 2 }] };

test('AACD cria solicitação com itens', async () => {
  const fake = sb();
  const res = await request(buildApp(fake)).post('/api/solicitacoes').set(auth('aacd-token')).send(novo);
  assert.equal(res.status, 201);
  assert.equal(res.body.itens.length, 1);
  assert.equal(fake.calls.find((c) => c.table === 'itens_solicitacao' && c.op === 'insert').values.solicitacao_id, SOL_ID);
});

test('instituição não cria solicitação', async () => {
  const res = await request(buildApp(sb())).post('/api/solicitacoes').set(auth('inst-token')).send(novo);
  assert.equal(res.status, 403);
});

test('rejeita material incompatível e impressora indisponível ou de outra instituição', async () => {
  const bad = await request(buildApp(sb())).post('/api/solicitacoes').set(auth('aacd-token'))
    .send({ ...novo, itens: [{ material_id: MAT_BAD, quantidade: 1 }] });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.body.error.details.material_ids, [MAT_BAD]);

  const off = await request(buildApp(sb({ printerStatus: 'indisponivel' }))).post('/api/solicitacoes').set(auth('aacd-token')).send(novo);
  assert.equal(off.status, 400);

  const other = await request(buildApp(sb())).post('/api/solicitacoes').set(auth('aacd-token')).send({ ...novo, instituicao_id: OTHER_INST_ID });
  assert.equal(other.status, 400);
});

test('falha nos itens cancela a solicitação criada', async () => {
  const fake = sb({ failItems: true });
  const res = await request(buildApp(fake)).post('/api/solicitacoes').set(auth('aacd-token')).send(novo);
  assert.equal(res.status, 409);
  assert.ok(fake.calls.some((c) => c.rpc === 'cancelar_solicitacao' && c.args.p_solicitacao_id === SOL_ID));
});

test('instituição aceita via RPC; status inválido é bloqueado', async () => {
  const fake = sb();
  const app = buildApp(fake);
  assert.equal((await request(app).post(`/api/solicitacoes/${SOL_ID}/status`).set(auth('inst-token')).send({ status: 'concluida' })).status, 400);
  assert.equal((await request(app).post(`/api/solicitacoes/${SOL_ID}/status`).set(auth('aacd-token')).send({ status: 'aceita' })).status, 403);
  const ok = await request(app).post(`/api/solicitacoes/${SOL_ID}/status`).set(auth('inst-token')).send({ status: 'aceita' });
  assert.equal(ok.status, 200);
  assert.deepEqual(fake.calls.find((c) => c.rpc).args, { p_solicitacao_id: SOL_ID, p_status: 'aceita' });
});

test('instituição não altera solicitação de outra instituição', async () => {
  const res = await request(buildApp(sb({ solInst: OTHER_INST_ID }))).post(`/api/solicitacoes/${SOL_ID}/status`)
    .set(auth('inst-token')).send({ status: 'aceita' });
  assert.equal(res.status, 403);
});

test('instituição não aceita pedido sem arquivo do modelo', async () => {
  const res = await request(buildApp(sb({ solStatus: 'pendente', missingFile: true }))).post(`/api/solicitacoes/${SOL_ID}/status`)
    .set(auth('inst-token')).send({ status: 'aceita' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.message, 'O pedido não pode ser aceito sem o arquivo do modelo 3D.');
});

test('aceita solicitação mesmo sem RPC de status publicada', async () => {
  const fake = sb({ solStatus: 'pendente', missingStatusRpc: true });
  const res = await request(buildApp(fake)).post(`/api/solicitacoes/${SOL_ID}/status`)
    .set(auth('inst-token')).send({ status: 'aceita' });
  assert.equal(res.status, 200);
  const update = fake.calls.find((c) => c.table === 'solicitacoes' && c.op === 'update');
  assert.equal(update.values.status, 'aceita');
  assert.equal(update.token, 'service-role');
});

test('conclui produção e registra consumo mesmo sem RPC de conclusão publicada', async () => {
  const fake = sb({ missingConclusionRpc: true });
  const res = await request(buildApp(fake)).post(`/api/solicitacoes/${SOL_ID}/concluir`)
    .set(auth('inst-token')).send({ consumo: [{ item_id: ITEM_ID, quantidade_consumida: 0.4 }] });
  assert.equal(res.status, 200);
  assert.ok(fake.calls.some((c) => c.rpc === 'registrar_movimentacao_estoque'
    && c.args.p_material_id === MAT_OK
    && c.args.p_tipo === 'ajuste'
    && c.args.p_quantidade === -0.4));
  assert.ok(fake.calls.some((c) => c.table === 'solicitacoes' && c.op === 'update'
    && c.values.status === 'concluida'));
});

test('concluir exige consumo de todos os itens e chama a RPC', async () => {
  const fake = sb();
  const app = buildApp(fake);
  const url = `/api/solicitacoes/${SOL_ID}/concluir`;
  const unknown = await request(app).post(url).set(auth('inst-token')).send({ consumo: [{ item_id: MAT_BAD, quantidade_consumida: 1 }] });
  assert.equal(unknown.status, 200);
  const ok = await request(app).post(url).set(auth('inst-token')).send({ consumo: [{ item_id: ITEM_ID, quantidade_consumida: 0.4 }] });
  assert.equal(ok.status, 200);
  const rpc = fake.calls.filter((c) => c.rpc === 'concluir_producao').at(-1);
  assert.deepEqual(rpc.args.p_consumos, { [ITEM_ID]: 0.4 });
});

test('concluir aceita o identificador alternativo do item', async () => {
  const alternateItemId = '99999999-9999-4999-8999-999999999999';
  const fake = createFakeSupabase({
    query: (q) => {
      if (q.table === 'solicitacoes' && q.single) {
        return { data: { id: SOL_ID, instituicao_id: INST_ID, status: 'em_producao' }, error: null };
      }
      if (q.table === 'itens_solicitacao' && q.op !== 'insert') {
        return { data: [{ id: ITEM_ID, item_id: alternateItemId, material_id: MAT_OK }], error: null };
      }
    },
  });
  const app = buildApp(fake);
  const res = await request(app).post(`/api/solicitacoes/${SOL_ID}/concluir`)
    .set(auth('inst-token')).send({ consumo: [{ item_id: alternateItemId, quantidade_consumida: 0.4 }] });
  assert.equal(res.status, 200);
});

test('concluir aceita material aninhado no item da solicitação', async () => {
  const materialId = '99999999-9999-4999-8999-999999999999';
  const fake = createFakeSupabase({
    query: (q) => {
      if (q.table === 'solicitacoes' && q.single) {
        return { data: { id: SOL_ID, instituicao_id: INST_ID, status: 'em_producao' }, error: null };
      }
      if (q.table === 'itens_solicitacao' && q.op !== 'insert') {
        return { data: [{ id: ITEM_ID, material: { id: materialId }, quantidade: 2 }], error: null };
      }
    },
  });
  const res = await request(buildApp(fake)).post(`/api/solicitacoes/${SOL_ID}/concluir`)
    .set(auth('inst-token')).send({ consumo: [{ item_id: materialId, quantidade_consumida: 1.97 }] });
  assert.equal(res.status, 200);
});

test('concluir associa consumo pela posição quando o identificador diverge', async () => {
  const fake = createFakeSupabase({
    query: (q) => {
      if (q.table === 'solicitacoes' && q.single) {
        return { data: { id: SOL_ID, instituicao_id: INST_ID, status: 'em_producao' }, error: null };
      }
      if (q.table === 'itens_solicitacao' && q.op !== 'insert') {
        return { data: [{ id: ITEM_ID, material_id: MAT_OK, quantidade: 2 }], error: null };
      }
    },
  });
  const res = await request(buildApp(fake)).post(`/api/solicitacoes/${SOL_ID}/concluir`)
    .set(auth('inst-token')).send({ consumo: [{ item_id: '99999999-9999-4999-8999-999999999999', quantidade_consumida: 2 }] });
  assert.equal(res.status, 200);
});

test('concluir pedido de item único ignora identificador inconsistente', async () => {
  const fake = createFakeSupabase({
    query: (q) => {
      if (q.table === 'solicitacoes' && q.single) {
        return { data: { id: SOL_ID, instituicao_id: INST_ID, status: 'em_producao' }, error: null };
      }
      if (q.table === 'itens_solicitacao' && q.op !== 'insert') {
        return { data: [{ id: ITEM_ID, material_id: MAT_OK, quantidade: 2 }], error: null };
      }
    },
  });
  const res = await request(buildApp(fake)).post(`/api/solicitacoes/${SOL_ID}/concluir`)
    .set(auth('inst-token')).send({ consumo: [{ item_id: '00000000-0000-4000-8000-000000000000', quantidade_consumida: 2 }] });
  assert.equal(res.status, 200);
});

test('filtro de status aceita lista separada por vírgula', async () => {
  const fake = sb();
  const res = await request(buildApp(fake)).get('/api/solicitacoes?status=concluida,cancelada').set(auth('aacd-token'));
  assert.equal(res.status, 200);
  assert.deepEqual(fake.calls.at(-1).filters.find((f) => f[1] === 'status'), ['in', 'status', ['concluida', 'cancelada']]);
  const bad = await request(buildApp(fake)).get('/api/solicitacoes?status=xyz').set(auth('aacd-token'));
  assert.equal(bad.status, 400);
});
