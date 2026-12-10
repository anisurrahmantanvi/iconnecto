import { Briefcase, CalendarDays, GraduationCap, Heart, MapPin, Pencil } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { ProfileAbout as About } from '@/types/db'

const STATUS_LABEL = { single: 'Single', married: 'Married' } as const

function Item({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <li className="ab-item">
      <span className="ab-item__icon" aria-hidden>{icon}</span>
      <span className="ab-item__text"><strong>{label}</strong><span className="muted">{value}</span></span>
    </li>
  )
}

/** "About" card on a profile: introduction, work/education, places, personal details. Sections appear only when filled in. */
/** The bio is already shown at the top of the profile; showing it again here made it appear twice. */
const SHOW_INTRO = false

export function ProfileAbout({ about, joinedAt, bio, isMe }: { about: About | null; joinedAt: string; bio?: string | null; isMe?: boolean }) {
  const joined = new Date(joinedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const pro = about?.work || about?.education
  return (
    <section className="ab" aria-label="About">
      <header className="ab-head">
        <h2>About</h2>
        {isMe ? <Link to="/settings/profile" className="ab-edit"><Pencil size={14} aria-hidden /> Edit</Link> : null}
      </header>

      {SHOW_INTRO && bio?.trim() ? (
        <div className="ab-sec">
          <span className="ab-kicker">INTRODUCTION</span>
          <p className="ab-intro">{bio.trim()}</p>
        </div>
      ) : null}

      {pro ? (
        <div className="ab-sec">
          <h3>Professional Identity</h3>
          <ul className="ab-list">
            {about?.work ? <Item icon={<Briefcase size={20} />} label="Work" value={about.work} /> : null}
            {about?.education ? <Item icon={<GraduationCap size={20} />} label="Education" value={about.education} /> : null}
          </ul>
        </div>
      ) : null}

      {about?.location ? (
        <div className="ab-sec">
          <h3>Places</h3>
          <ul className="ab-list"><Item icon={<MapPin size={20} />} label="Lives in" value={about.location} /></ul>
        </div>
      ) : null}

      <div className="ab-sec">
        <h3>Personal Details</h3>
        <div className="ab-grid">
          {about?.relationship_status ? (
            <div className="ab-cell"><Heart size={18} aria-hidden /><span className="small muted">Relationship</span><strong>{STATUS_LABEL[about.relationship_status]}</strong></div>
          ) : null}
          <div className="ab-cell"><CalendarDays size={18} aria-hidden /><span className="small muted">Joined</span><strong>{joined}</strong></div>
        </div>
      </div>
    </section>
  )
}
