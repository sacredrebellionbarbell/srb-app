import React, { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import Auth from './components/Auth'
import UpdatePassword from './components/UpdatePassword'
import Nav from './components/Nav'
import Workouts from './components/Workouts'
import PostWorkout from './components/PostWorkout'
import PhotoWorkout from './components/PhotoWorkout'
import Profile from './components/Profile'
import Schedule from './components/Schedule'
import Challenge from './components/Challenge'
import { hasClassAccess } from './utils/access'
import CRM from './components/CRM'
import WaiverForm from './components/WaiverForm'
import Onboarding from './components/Onboarding'
import Kiosk from './components/Kiosk'
import SupertotalRegistration from './components/SupertotalRegistration'
import Programs from './components/Programs'
import Resources from './components/Resources'
import AthleteMomentum from './components/AthleteMomentum'
import SheetImport from './components/SheetImport'
import CommandCenter from './components/CommandCenter'
import CoachPlanner from './components/CoachPlanner'
import Nutrition from './components/Nutrition'
import { isPaidMember } from './utils/access'

const LAST_TAB_KEY = 'srb-last-tab'
const APP_TABS = new Set([
  'command', 'workouts', 'schedule', 'open-gym-tools', 'challenge', 'planner', 'post', 'programs',
  'resources', 'nutrition', 'photo', 'sheet-import', 'crm', 'shop', 'profile'
])
const COACH_TABS = new Set(['command', 'open-gym-tools', 'planner', 'post', 'photo', 'sheet-import', 'crm'])

function getSavedTab() {
  try {
    const savedTab = window.localStorage.getItem(LAST_TAB_KEY)
    return savedTab !== 'schedule' && APP_TABS.has(savedTab) ? savedTab : 'workouts'
  } catch {
    return 'workouts'
  }
}

function KioskWrapper() {
  if (window.location.pathname === '/kiosk') return <Kiosk />
  if (window.location.pathname === '/supertotal') return <SupertotalRegistration />
  return <AppMain />
}

export default KioskWrapper

function AppMain() {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [tab, setTab] = useState(getSavedTab)
  const [loading, setLoading] = useState(true)
  const [passwordRecovery, setPasswordRecovery] = useState(window.location.pathname === '/reset')

  useEffect(() => {
    if ('clearAppBadge' in navigator) navigator.clearAppBadge().catch(() => {})
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      if (session) fetchProfile(session.user.id)
      else setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      setSession(session)
      if (session) fetchProfile(session.user.id)
      else { setProfile(null); setLoading(false) }
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_TAB_KEY, tab)
    } catch {
      // The app still works when private browsing blocks local storage.
    }
  }, [tab])

  useEffect(() => {
    if (!profile) return
    const isCoach = profile.role === 'coach'
    const canUseNutrition = isCoach || isPaidMember(profile)
    if ((COACH_TABS.has(tab) && !isCoach) || (tab === 'nutrition' && !canUseNutrition)) {
      setTab('workouts')
    }
  }, [profile, tab])

  const fetchProfile = async (userId) => {
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).single()
    setProfile(data)
    setLoading(false)
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    setTab('workouts')
  }

  if (loading) return (
    <div className="app">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <div style={{ fontFamily: 'Cinzel, serif', color: 'var(--gold-dark)', letterSpacing: '4px', fontSize: '14px', textTransform: 'uppercase' }}>
          Sacred Rebellion Barbell
        </div>
      </div>
    </div>
  )

  if (passwordRecovery) {
    return (
      <div className="app">
        <UpdatePassword
          session={session}
          onComplete={() => {
            window.history.replaceState({}, '', '/')
            setPasswordRecovery(false)
          }}
        />
      </div>
    )
  }

  if (!session) return <div className="app"><Auth /></div>

  const needsOnboarding = profile && profile.role !== 'coach' && (
    !profile.waiver_signed ||
    (isPaidMember(profile) && !profile.member_agreement_signed) ||
    !profile.membership_type ||
    profile.membership_type === 'None' ||
    !profile.name ||
    !profile.phone
  )

  if (needsOnboarding) {
    return (
      <Onboarding
        user={session.user}
        profile={profile}
        onComplete={() => fetchProfile(session.user.id)}
      />
    )
  }

  const isCoach = profile?.role === 'coach'

  return (
    <div className="app">
      <Nav user={session.user} profile={profile} tab={tab} setTab={setTab} onLogout={handleLogout} />
      <main className="main">
        <AthleteMomentum user={session.user} profile={profile} />
        {tab === 'command' && isCoach && <CommandCenter user={session.user} />}
        {(tab === 'workouts' || tab === 'schedule') && <Schedule user={session.user} profile={profile}
          renderWorkout={(date, track) => <Workouts user={session.user} profile={profile} trainingDate={date} classTrack={track} />} />}
        {tab === 'open-gym-tools' && isCoach && <Schedule user={session.user} profile={profile} manageOpenGym />}
        {tab === 'challenge' && (isCoach || hasClassAccess(profile)
          ? <Challenge user={session.user} isCoach={isCoach} />
          : <p>Challenges are available to Class Access members.</p>)}
        {tab === 'planner' && isCoach && <CoachPlanner setTab={setTab} />}
        {tab === 'post' && isCoach && <PostWorkout user={session.user} onPosted={() => {}} />}
        {tab === 'programs' && <Programs user={session.user} profile={profile} />}
        {tab === 'resources' && <Resources user={session.user} profile={profile} />}
        {tab === 'nutrition' && (isCoach || isPaidMember(profile)) && <Nutrition user={session.user} profile={profile} />}
        {tab === 'photo' && isCoach && <PhotoWorkout user={session.user} onPosted={() => setTab('workouts')} />}
        {tab === 'sheet-import' && isCoach && <SheetImport />}
        {tab === 'crm' && isCoach && <CRM user={session.user} />}
        {tab === 'shop' && (
          <div style={{ textAlign: 'center', padding: '4rem 2rem' }}>
            <div style={{ fontFamily: 'Cinzel, serif', fontSize: '28px', color: 'var(--gold-light)', letterSpacing: '3px', marginBottom: '1rem' }}>SRB Gear</div>
            <div style={{ width: '60px', height: '1px', background: 'var(--gold)', margin: '0 auto 1.5rem', opacity: 0.5 }} />
            <p style={{ fontSize: '15px', color: 'var(--charcoal-light)', marginBottom: '2rem', lineHeight: 1.7, maxWidth: '400px', margin: '0 auto 2rem' }}>
              Rep the rebellion. Sacred Rebellion Barbell apparel and gear — built for people who take the barbell seriously.
            </p>
            <a
              href="https://sacredrebellionbarbell.printify.me"
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: 'inline-block', background: 'var(--gold-dark)', border: '1px solid var(--gold)', color: 'var(--gold-light)', fontFamily: 'Cinzel, serif', fontSize: '13px', letterSpacing: '3px', textTransform: 'uppercase', padding: '14px 32px', textDecoration: 'none', borderRadius: '2px' }}
            >
              Shop Now
            </a>
          </div>
        )}
        {tab === 'profile' && <Profile user={session.user} profile={profile} onProfileUpdate={() => fetchProfile(session.user.id)} />}
      </main>
    </div>
  )
}
