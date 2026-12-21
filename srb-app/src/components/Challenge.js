import React, { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

const CADENCES = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', once: 'One time' }
const START = { title: '', notes: '', cadence: 'daily', points: 1, starts_on: '', ends_on: '' }
const gymDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chicago' }).format(new Date())

function period(task, today) {
  if (task.cadence === 'once') return task.starts_on
  if (task.cadence === 'monthly') return today.slice(0, 7) + '-01'
  if (task.cadence !== 'weekly') return today
  const date = new Date(today + 'T12:00:00Z')
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  return date.toISOString().slice(0, 10)
}

export default function Challenge({ isCoach, user }) {
  const [form, setForm] = useState(START)
  const [tasks, setTasks] = useState([])
  const [done, setDone] = useState([])
  const [leaders, setLeaders] = useState([])
  const [windowKey, setWindowKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [today, setToday] = useState(gymDate)
  useEffect(() => {
    const refreshDate = () => setToday(gymDate())
    const timer = window.setInterval(refreshDate, 1000)
    document.addEventListener('visibilitychange', refreshDate)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshDate)
    }
  }, [])
  const load = useCallback(async () => {
    const [t, c] = await Promise.all([
      supabase.from('challenge_tasks').select('*').order('starts_on', { ascending: false }),
      supabase.from('challenge_completions').select('task_id, period_start').eq('athlete_id', user.id)
    ])
    if (t.error || c.error) { setError((t.error || c.error).message); return }
    setTasks(t.data)
    setDone(c.data)
  }, [user.id])
  useEffect(() => { load() }, [load])
  const keyOf = t => t.starts_on + '/' + t.ends_on
  const windows = [...new Set(tasks.map(keyOf))]
  const selected = windowKey || windows.find(key => {
    const [start, end] = key.split('/')
    return today >= start && today <= end
  }) || windows[0]
  const isComplete = task => done.some(c => c.task_id === task.id && c.period_start === period(task, today))
  const selectedTasks = tasks.filter(t => keyOf(t) === selected)
  const completedWeekly = selectedTasks.filter(t => t.cadence === 'weekly' && isComplete(t))
  const visibleTasks = selectedTasks.filter(t => !completedWeekly.includes(t))
  useEffect(() => {
    if (!selected) return
    let active = true
    const [from_date, through_date] = selected.split('/')
    supabase.rpc('challenge_standings', { from_date, through_date }).then(({ data, error }) => {
      if (!active) return
      if (error) setError(error.message)
      else setLeaders(data)
    })
    return () => { active = false }
  }, [selected, done])
  const save = async (event) => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const { error } = await supabase.from('challenge_tasks').insert({ ...form, title: form.title.trim(), points: Number(form.points) })
      if (error) throw error
      setWindowKey(keyOf(form)); setForm(current => ({ ...current, title: '', notes: '' })); await load()
    } catch (error) { setError(error.message) } finally { setBusy(false) }
  }
  const complete = async task => {
    setBusy(true); setError('')
    try {
      const { error } = await supabase.rpc('complete_challenge_task', { task: task.id })
      if (error) throw error
      await load()
    } catch (error) { setError(error.message) } finally { setBusy(false) }
  }
  const input = (field, label, type, options = {}) => <label>{label}<input required type={type} {...options} value={form[field]} onChange={e => setForm({ ...form, [field]: e.target.value })} /></label>
  const editTask = task => isCoach && <button className="btn-ghost" onClick={() => setEditing(task)}>Edit Task</button>
  const saveTask = async event => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const { error } = await supabase.from('challenge_tasks').update({ title: editing.title.trim(), notes: editing.notes?.trim() || '', points: Number(editing.points) }).eq('id', editing.id).select('id').single()
      if (error) throw error
      setEditing(null)
      await load()
    } catch (error) { setError(error.message) } finally { setBusy(false) }
  }
  return <section>
    <h2 className="section-title">Challenge</h2>
    {error && <div role="alert" className="auth-error">{error}</div>}
    {isCoach && editing && <form className="panel field" onSubmit={saveTask}>
      <h3>Edit Task</h3>
      <label>Task name<input required maxLength={120} value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} /></label>
      <label>Points<input required type="number" min="1" max="10000" value={editing.points} onChange={e => setEditing({ ...editing, points: e.target.value })} /></label>
      <label>Notes<textarea maxLength={2000} value={editing.notes || ''} onChange={e => setEditing({ ...editing, notes: e.target.value })} /></label>
      <p>This also updates points for athletes who already completed this task.</p>
      <button className="btn-sm" disabled={busy}>Save Task</button>
      <button type="button" className="btn-ghost" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
    </form>}
    {isCoach && <details className="panel"><summary>Add Task</summary>
      <form className="field" onSubmit={save}>
        {input('title', 'Task name', 'text', { maxLength: 120 })}
        <label>Notes<textarea maxLength={2000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
        <label>Repeats<select value={form.cadence} onChange={e => setForm({ ...form, cadence: e.target.value })}>
          {Object.entries(CADENCES).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </select></label>
        {input('points', 'Points', 'number', { min: 1, max: 10000 })}
        {input('starts_on', 'Challenge starts', 'date')}
        {input('ends_on', 'Challenge ends', 'date', { min: form.starts_on })}
        <button className="btn-sm" disabled={busy}>Add Task</button>
      </form>
    </details>}
    {!selected ? <p>No challenge tasks yet.</p> : <>
      <div className="field"><label>Challenge dates<select value={selected} onChange={e => { setLeaders([]); setWindowKey(e.target.value) }}>
        {windows.map(key => <option key={key} value={key}>{key.replace('/', ' to ')}</option>)}
      </select></label></div>
      <div className="panel"><h3>Leaderboard</h3>
        {!leaders.length ? <p>No points yet.</p> : <ol>
          {leaders.map(row => <li key={row.athlete_id}>{row.athlete_name}{row.athlete_id === user.id ? ' (you)' : ''}: <strong>{row.points} pts</strong></li>)}
        </ol>}
      </div>
      <div className="panel"><h3>Tasks</h3>
        {!visibleTasks.length && <p>No remaining tasks.</p>}
        {visibleTasks.map(t => {
          const completeNow = isComplete(t)
          const active = today >= t.starts_on && today <= t.ends_on
          return <div className="class-meta" key={t.id} style={{ flexWrap: 'wrap', marginBottom: 10 }}>
            <strong>{t.title}</strong><span>{CADENCES[t.cadence]} · {t.points} pts</span>
            {editTask(t)}
            <button className="btn-sm" disabled={busy || completeNow || !active} onClick={() => complete(t)}>
              {completeNow ? 'Completed' : active ? 'Mark complete' : today < t.starts_on ? 'Upcoming' : 'Ended'}
            </button>
            {t.notes && <div style={{ flexBasis: '100%', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t.notes}</div>}
          </div>
        })}
      </div>
      {completedWeekly.length > 0 && <details className="panel" key={selected + '/' + period({ cadence: 'weekly' }, today)}>
        <summary>Completed This Week ({completedWeekly.length})</summary>
        <ul>{completedWeekly.map(t => <li key={t.id}>{t.title} · {t.points} pts {editTask(t)}
          {t.notes && <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t.notes}</div>}
        </li>)}</ul>
      </details>}
    </>}
  </section>
}
