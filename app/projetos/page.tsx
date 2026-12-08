'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { Toaster, toast } from 'react-hot-toast'
import { Briefcase, Plus, Calendar, CheckCircle2, Clock, ChevronDown, ChevronUp, UserCircle, Pencil, Trash2 } from 'lucide-react'
import AnexosProjeto from './_components/AnexosProjeto'
import { removerAnexosDoProjeto } from './_lib/anexos'

type Projeto = {
  id: string
  nome: string
  descricao: string
  status: string
  data_inicio: string
  data_fim_prevista: string
  estatisticas?: {
    total_tarefas: number
    concluidas: number
    progresso: number
  }
  tarefas?: any[] // 💡 NOVO: Guarda as tarefas vinculadas para o Drill-down
}

// 💡 Helper para manter as cores de status iguais às do Kanban
const badge = (s?: string | null) => {
  const st = (s || 'Pendente').toLowerCase()
  if (st.includes('concl')) return 'bg-[#2d6943]/10 text-[#2d6943] dark:bg-[#2d6943]/20 dark:text-[#4ade80]' 
  if (st.includes('and')) return 'bg-teal-600/10 text-teal-600 dark:bg-[#0f88a8]/20 dark:text-[#7dd3fc]'   
  if (st.includes('aguard')) return 'bg-[#a78bfa]/10 text-[#7c3aed] dark:bg-[#a78bfa]/20 dark:text-[#c4b5fd]' 
  if (st.includes('pend')) return 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
  return 'bg-navy-100 text-ink-700 dark:bg-slate-800 dark:text-slate-300'
}

// 💡 Helper para ler múltiplos responsáveis
const getResponsaveis = (atv: any) => {
  if (atv?.responsaveis_lista && Array.isArray(atv.responsaveis_lista) && atv.responsaveis_lista.length > 0) return atv.responsaveis_lista;
  if (atv?.responsaveis) return [atv.responsaveis];
  return [];
}

export default function ProjetosPage() {
  const router = useRouter()
  const [projetos, setProjetos] = useState<Projeto[]>([])
  const [loading, setLoading] = useState(true)
  // Admin edita, apaga e gerencia anexos; criar projeto é liberado para qualquer usuário logado.
  const [isAdmin, setIsAdmin] = useState(false)
  const [podeCriar, setPodeCriar] = useState(false)
  const [projetosOcupados, setProjetosOcupados] = useState<Set<string>>(new Set())
  const [apagandoId, setApagandoId] = useState<string | null>(null)
  
  // 💡 NOVO ESTADO: Controla qual projeto está com o Drill-down aberto
  const [expandedProjId, setExpandedProjId] = useState<string | null>(null)

  // Estado do Modal (create + edit)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [novoNome, setNovoNome] = useState('')
  const [novaDesc, setNovaDesc] = useState('')
  const [novoInicio, setNovoInicio] = useState(new Date().toISOString().slice(0, 10))
  const [novoFim, setNovoFim] = useState('')
  const [novoStatus, setNovoStatus] = useState('Em Andamento')
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    verificarAcesso()
    carregarProjetos()
  }, [])

  const verificarAcesso = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return router.push('/login')
    const { data } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    setIsAdmin(data?.role === 'admin')
    setPodeCriar(true)
  }

  const carregarProjetos = async () => {
    setLoading(true)
    try {
      const { data: projs, error } = await supabase.from('projetos').select('*').order('created_at', { ascending: false })
      if (error) throw error

      // 💡 ATUALIZADO: Agora busca também os detalhes internos das tarefas (Nome, Status, Responsáveis)
      const { data: tarefas } = await supabase
        .from('tarefas_diarias')
        .select(`
          id, status, data_vencimento, 
          atividades!inner(projeto_id, nome_atividade, responsaveis_lista, responsaveis(nome))
        `)
        .not('atividades.projeto_id', 'is', null)

      const projetosComEstat = (projs || []).map(p => {
        const tarefasDoProj = (tarefas || []).filter((t: any) => t.atividades.projeto_id === p.id)
        const total = tarefasDoProj.length
        const concluidas = tarefasDoProj.filter(t => (t.status || '').toLowerCase().includes('concl')).length
        const progresso = total > 0 ? Math.round((concluidas / total) * 100) : 0

        // Ordena as tarefas: Pendentes primeiro, Concluídas no final
        const tarefasOrdenadas = tarefasDoProj.sort((a, b) => {
          const aConcl = (a.status || '').toLowerCase().includes('concl') ? 1 : 0
          const bConcl = (b.status || '').toLowerCase().includes('concl') ? 1 : 0
          return aConcl - bConcl
        })

        return { ...p, estatisticas: { total_tarefas: total, concluidas, progresso }, tarefas: tarefasOrdenadas }
      })

      setProjetos(projetosComEstat)
    } catch (error) {
      toast.error('Erro ao carregar projetos.')
    } finally {
      setLoading(false)
    }
  }

  const abrirEdicao = (p: Projeto) => {
    setEditingId(p.id)
    setNovoNome(p.nome || '')
    setNovaDesc(p.descricao || '')
    setNovoInicio(p.data_inicio ? p.data_inicio.slice(0, 10) : '')
    setNovoFim(p.data_fim_prevista ? p.data_fim_prevista.slice(0, 10) : '')
    setNovoStatus(p.status || 'Em Andamento')
    setModalOpen(true)
  }

  const abrirCriacao = () => {
    setEditingId(null)
    setNovoNome(''); setNovaDesc('')
    setNovoInicio(new Date().toISOString().slice(0, 10))
    setNovoFim(''); setNovoStatus('Em Andamento')
    setModalOpen(true)
  }

  const salvarProjeto = async () => {
    if (!novoNome.trim()) return toast.error('O nome do projeto é obrigatório.')
    setSalvando(true)
    const toastId = toast.loading(editingId ? 'A atualizar projeto...' : 'A criar projeto...')

    try {
      const payload = {
        nome: novoNome,
        descricao: novaDesc,
        data_inicio: novoInicio || null,
        data_fim_prevista: novoFim || null,
        status: novoStatus || 'Em Andamento',
      }

      const { error } = editingId
        ? await supabase.from('projetos').update(payload).eq('id', editingId)
        : await supabase.from('projetos').insert([payload])
      if (error) throw error

      toast.success(editingId ? 'Projeto atualizado!' : 'Projeto criado!', { id: toastId })
      setModalOpen(false); setEditingId(null)
      setNovoNome(''); setNovaDesc(''); setNovoFim('')
      carregarProjetos()
    } catch (error: any) {
      toast.error(`Erro: ${error?.message || 'falha'}`, { id: toastId })
    } finally {
      setSalvando(false)
    }
  }

  const apagarProjeto = async (p: Projeto) => {
    if (apagandoId || projetosOcupados.has(p.id)) return
    const total = p.estatisticas?.total_tarefas || 0
    const msg = total > 0
      ? `Apagar "${p.nome}"?\n\n${total} tarefa(s) estão vinculadas — elas NÃO serão apagadas, só serão desassociadas do projeto (projeto_id vira null).\n\nContinuar?`
      : `Apagar "${p.nome}"?\n\nNão pode ser desfeito.`
    if (!window.confirm(`${msg}\n\nOs anexos deste projeto também serão excluídos permanentemente.`)) return

    setApagandoId(p.id)
    const toastId = toast.loading('A apagar...')
    try {
      await removerAnexosDoProjeto(p.id)
      // Desassocia tarefas primeiro (atividades.projeto_id → null)
      if (total > 0) {
        await supabase.from('atividades').update({ projeto_id: null }).eq('projeto_id', p.id)
      }
      const { error } = await supabase.from('projetos').delete().eq('id', p.id)
      if (error) throw error
      toast.success('Projeto apagado!', { id: toastId })
      carregarProjetos()
    } catch (error: any) {
      toast.error(`Erro: ${error?.message || 'falha'}`, { id: toastId })
    } finally {
      setApagandoId(null)
    }
  }

  const formatarData = (d: string) => {
    if (!d) return '—'
    return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
  }

  const toggleExpand = (id: string) => {
    setExpandedProjId(prev => prev === id ? null : id)
  }

  return (
    <div className="min-h-screen bg-navy-50 p-5 font-sans dark:bg-slate-950">
      <Toaster position="bottom-right" toastOptions={{ style: { background: '#031D2D', color: '#fff' } }} />

      <header className="mb-5 flex items-center justify-between rounded-lg border border-line/50 bg-white p-4 shadow-card dark:border-slate-800/50 dark:bg-slate-900">
        <div>
          <h1 className="text-3xl font-extrabold text-slate-950 dark:text-white tracking-tighter flex items-center gap-3">
            <Briefcase className="text-[#C7A77B]" size={28} /> Gestão de Projetos
          </h1>
          <p className="text-ink-500 text-sm mt-1.5 font-medium">Acompanhe as macro-entregas e faça drill-down nas atividades.</p>
        </div>

        {podeCriar && (
          <button onClick={abrirCriacao} className="flex items-center gap-2 bg-[#031D2D] hover:bg-navy-700 text-[#E5D6A7] px-6 py-3 rounded-md text-sm font-bold transition-all shadow-md">
            <Plus size={18} /> Novo Projeto
          </button>
        )}
      </header>

      {loading ? (
        <div className="text-center py-20 text-[#031D2D] font-medium animate-pulse">A carregar portfólio...</div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {projetos.map(proj => {
            const isExpanded = expandedProjId === proj.id
            
            return (
              <div key={proj.id} className="group relative flex flex-col overflow-hidden rounded-lg border border-line/80 bg-white p-4 shadow-card transition-all duration-300 hover:shadow-card-hover dark:border-slate-800 dark:bg-slate-900">
                <div className={`absolute top-0 left-0 w-full h-1.5 ${proj.status === 'Concluído' ? 'bg-[#5A755C]' : 'bg-[#C7A77B]'}`}></div>
                
                <div className="flex justify-between items-start mb-4 pt-2 gap-3">
                  <h3 className="text-xl font-bold text-ink-900 dark:text-white leading-tight tracking-tight flex-1 min-w-0">{proj.nome}</h3>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md whitespace-nowrap ${proj.status === 'Concluído' ? 'bg-[#5A755C]/10 text-[#5A755C]' : 'bg-[#C7A77B]/10 text-[#C7A77B]'}`}>
                      {proj.status}
                    </span>
                    {isAdmin && (
                      <>
                        <button
                          onClick={() => abrirEdicao(proj)}
                          className="text-ink-400 hover:text-teal-600 dark:hover:text-[#38bdf8] hover:bg-navy-100 dark:hover:bg-slate-800 p-1.5 rounded-md transition-colors"
                          title="Editar projeto"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          onClick={() => apagarProjeto(proj)}
                          disabled={!!apagandoId || projetosOcupados.has(proj.id)}
                          className="text-ink-400 hover:text-[#b43a3d] dark:hover:text-[#f87171] hover:bg-navy-100 dark:hover:bg-slate-800 p-1.5 rounded-md transition-colors"
                          title="Apagar projeto"
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                
                <p className="text-sm text-ink-500 dark:text-slate-400 mb-6 line-clamp-2 min-h-[40px]">{proj.descricao || 'Sem descrição'}</p>

                <div className="mt-auto space-y-6">
                  <div className="flex justify-between text-xs font-semibold text-ink-500 bg-navy-50 dark:bg-slate-800/50 p-3 rounded-md border border-line dark:border-slate-800">
                    <div className="flex items-center gap-1.5"><Calendar size={14} className="text-[#C7A77B]"/> Início: {formatarData(proj.data_inicio)}</div>
                    <div className="flex items-center gap-1.5"><Clock size={14} className="text-[#031D2D] dark:text-white"/> Prazo: {formatarData(proj.data_fim_prevista)}</div>
                  </div>

                  <div className="pt-2">
                    <div className="flex justify-between text-sm mb-2 font-medium">
                      <span className="text-ink-700 dark:text-slate-300 flex items-center gap-1.5">
                        <CheckCircle2 size={16} className={proj.estatisticas?.progresso === 100 ? 'text-[#5A755C]' : 'text-ink-400'}/> Progresso
                      </span>
                      <span className="text-[#031D2D] dark:text-white font-bold">{proj.estatisticas?.progresso}%</span>
                    </div>
                    <div className="h-2.5 w-full bg-navy-100 dark:bg-slate-800 rounded-full overflow-hidden shadow-inner">
                      <div className="h-full bg-[#031D2D] dark:bg-[#C7A77B] rounded-full transition-all duration-1000 ease-out" style={{ width: `${proj.estatisticas?.progresso}%` }}></div>
                    </div>
                    <div className="mt-2 flex justify-between items-center text-[11px] text-ink-400">
                      <span>{proj.estatisticas?.concluidas} de {proj.estatisticas?.total_tarefas} tarefas concluídas</span>
                      
                      {/* 💡 BOTÃO DRILL-DOWN */}
                      <button 
                        onClick={() => toggleExpand(proj.id)}
                        className="flex items-center gap-1 font-bold text-teal-600 dark:text-[#38bdf8] hover:text-navy-700 dark:hover:text-white transition-colors"
                      >
                        {isExpanded ? 'Ocultar Tarefas' : 'Ver Tarefas'}
                        {isExpanded ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}
                      </button>
                    </div>
                  </div>

                  {/* 💡 SESSÃO DRILL-DOWN (LISTA DE TAREFAS) */}
                  <AnexosProjeto projetoId={proj.id} isAdmin={isAdmin} disabled={apagandoId === proj.id} onBusyChange={busy => {
                    setProjetosOcupados(prev => {
                      const next = new Set(prev)
                      if (busy) next.add(proj.id)
                      else next.delete(proj.id)
                      return next
                    })
                  }} />
                  {isExpanded && (
                    <div className="pt-5 mt-4 border-t border-line dark:border-slate-800 animate-in fade-in slide-in-from-top-4 duration-300">
                      <h4 className="text-[10px] font-bold text-ink-400 dark:text-slate-500 uppercase tracking-widest mb-3">Detalhamento das Atividades</h4>
                      
                      <div className="space-y-2 max-h-[220px] overflow-y-auto custom-scrollbar pr-2">
                        {proj.tarefas?.map((t: any) => {
                          const respsList = getResponsaveis(t.atividades);
                          const nomes = respsList.length > 0 ? respsList.map((res:any) => res.nome).join(', ') : 'Sem Responsável';
                          
                          return (
                            <div key={t.id} className="bg-navy-50 dark:bg-slate-800/40 p-3 rounded-md border border-line dark:border-slate-700/50 flex flex-col gap-2 hover:border-teal-500/30 transition-colors">
                              <div className="flex justify-between items-start gap-3">
                                <span className="text-sm font-semibold text-ink-900 dark:text-white leading-tight">
                                  {t.atividades?.nome_atividade || 'Tarefa sem nome'}
                                </span>
                                <span className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 ${badge(t.status)}`}>
                                  {t.status}
                                </span>
                              </div>
                              
                              <div className="flex justify-between items-center text-[10px] font-medium">
                                <div className="flex items-center gap-1.5 text-ink-500 bg-white dark:bg-slate-900 px-2 py-1 rounded border border-line dark:border-slate-700 truncate max-w-[180px]" title={nomes}>
                                  <UserCircle size={12} className="text-[#C7A77B]" />
                                  <span className="truncate">{nomes}</span>
                                </div>
                                <span className="text-ink-400">
                                  Vence: {formatarData(t.data_vencimento)}
                                </span>
                              </div>
                            </div>
                          )
                        })}
                        {(!proj.tarefas || proj.tarefas.length === 0) && (
                          <div className="text-center py-6 bg-navy-50 dark:bg-slate-800/30 rounded-md border border-dashed border-line dark:border-slate-700">
                            <p className="text-xs text-ink-400 font-medium">Nenhuma tarefa vinculada a este projeto ainda.</p>
                          </div>
                        )}
                      </div>
                      
                      <div className="mt-4 text-center">
                         <button onClick={() => router.push(`/tarefas?projeto=${encodeURIComponent(String(proj.id))}`)} className="text-xs font-bold text-[#C7A77B] hover:text-[#A68A63] transition-colors underline underline-offset-2">
                           Ir para o Kanban Gerir Tarefas
                         </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
          
          {projetos.length === 0 && (
            <div className="col-span-full text-center py-20 text-ink-500 bg-white dark:bg-slate-900 rounded-lg border border-dashed border-line dark:border-slate-800 shadow-card">
              Nenhum projeto ativo no momento. 
              {podeCriar && <span className="block mt-2 font-semibold text-[#031D2D] dark:text-white">Clique no botão "Novo Projeto" lá no topo para começar.</span>}
            </div>
          )}
        </div>
      )}

      {/* MODAL DO PROJETO: criar é para todos; editar continua só para admin */}
      {modalOpen && (editingId ? isAdmin : podeCriar) && (
        <div className="fixed inset-0 bg-[#031D2D]/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-lg shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-line dark:border-slate-800 flex justify-between items-center bg-navy-50/50 dark:bg-slate-950/50">
              <h2 className="text-xl font-bold text-ink-900 dark:text-white">{editingId ? 'Editar Projeto' : 'Criar Novo Projeto'}</h2>
              <button onClick={() => { setModalOpen(false); setEditingId(null) }} className="text-ink-400 hover:text-ink-700 bg-white dark:bg-slate-800 rounded-full p-1 border border-line dark:border-slate-700 transition-colors">✕</button>
            </div>
            <div className="p-6 space-y-5">
              <div>
                <label className="text-xs font-bold text-ink-500 uppercase tracking-wider block mb-1.5">Nome do Projeto</label>
                <input value={novoNome} onChange={e => setNovoNome(e.target.value)} className="w-full border border-line dark:border-slate-700 bg-navy-50 dark:bg-slate-950 rounded-md px-4 py-3 outline-none focus:border-[#C7A77B] text-ink-900 dark:text-white font-medium transition-colors" placeholder="Ex: Construção Dormitório..." />
              </div>
              <div>
                <label className="text-xs font-bold text-ink-500 uppercase tracking-wider block mb-1.5">Descrição / Objetivo</label>
                <textarea value={novaDesc} onChange={e => setNovaDesc(e.target.value)} rows={3} className="w-full border border-line dark:border-slate-700 bg-navy-50 dark:bg-slate-950 rounded-md px-4 py-3 outline-none focus:border-[#C7A77B] text-ink-900 dark:text-white font-medium resize-none transition-colors" placeholder="Qual o grande objetivo desta iniciativa?" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-ink-500 uppercase tracking-wider block mb-1.5">Data Início</label>
                  <input type="date" value={novoInicio} onChange={e => setNovoInicio(e.target.value)} className="w-full border border-line dark:border-slate-700 bg-navy-50 dark:bg-slate-950 rounded-md px-4 py-3 outline-none focus:border-[#C7A77B] text-ink-900 dark:text-white font-medium transition-colors" />
                </div>
                <div>
                  <label className="text-xs font-bold text-ink-500 uppercase tracking-wider block mb-1.5">Previsão Fim</label>
                  <input type="date" value={novoFim} onChange={e => setNovoFim(e.target.value)} className="w-full border border-line dark:border-slate-700 bg-navy-50 dark:bg-slate-950 rounded-md px-4 py-3 outline-none focus:border-[#C7A77B] text-ink-900 dark:text-white font-medium transition-colors" />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-ink-500 uppercase tracking-wider block mb-1.5">Status</label>
                <select
                  value={novoStatus}
                  onChange={e => setNovoStatus(e.target.value)}
                  className="w-full border border-line dark:border-slate-700 bg-navy-50 dark:bg-slate-950 rounded-md px-4 py-3 outline-none focus:border-[#C7A77B] text-ink-900 dark:text-white font-medium transition-colors"
                >
                  <option value="Em Andamento" className="dark:bg-slate-900">Em Andamento</option>
                  <option value="Concluído" className="dark:bg-slate-900">Concluído</option>
                  <option value="Pausado" className="dark:bg-slate-900">Pausado</option>
                  <option value="Cancelado" className="dark:bg-slate-900">Cancelado</option>
                </select>
              </div>
            </div>
            <div className="p-6 bg-navy-50/50 dark:bg-slate-950/50 flex justify-end gap-3 border-t border-line dark:border-slate-800">
              <button onClick={() => { setModalOpen(false); setEditingId(null) }} className="px-5 py-2.5 rounded-md text-sm font-semibold text-ink-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors">Cancelar</button>
              <button onClick={salvarProjeto} disabled={salvando} className="bg-[#C7A77B] hover:bg-[#A68A63] text-[#031D2D] px-6 py-2.5 rounded-md text-sm font-bold shadow-md transition-colors disabled:opacity-50 tracking-tight">
                {salvando ? 'A processar...' : (editingId ? 'Salvar Alterações' : 'Salvar Projeto')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
