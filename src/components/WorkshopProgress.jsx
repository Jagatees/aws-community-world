import { useState } from 'react';
import { ArrowSquareOutIcon, BookmarkSimpleIcon, CheckCircleIcon, ClockCounterClockwiseIcon, CopySimpleIcon, InfoIcon } from '@phosphor-icons/react';
import catalog from '../data/workshops.json';
import { workshopBrief } from '../utils/workshopPlay';

const workshops = new Map(catalog.workshops.map(item => [item.id, item]));

export function ProgressButtons({ item, passport }) {
  const { data, record } = passport;
  const saved = data.saved.includes(item.id), done = data.completed.includes(item.id);
  return <div className="workshop-progress-buttons">
    <button type="button" aria-pressed={saved} onClick={() => record('saved', item.id)}>
      <BookmarkSimpleIcon weight={saved ? 'fill' : 'bold'} />{saved ? 'Saved' : 'Save'}
    </button>
    <button type="button" aria-pressed={done} onClick={() => record('completed', item.id)}>
      <CheckCircleIcon weight={done ? 'fill' : 'bold'} />{done ? 'Completed' : 'Mark complete'}
    </button>
  </div>;
}

function CleanupButton({ item, passport }) {
  const tracked = passport.data.cleanup.includes(item.id);
  return <button type="button" className="cleanup-button" aria-pressed={tracked} onClick={() => passport.record('cleanup', item.id)}>
    {tracked ? <CheckCircleIcon weight="fill" /> : <ClockCounterClockwiseIcon />}
    {tracked ? 'Remove from cleanup list' : 'Add to cleanup list'}
  </button>;
}

function SandboxRequest({ title }) {
  const [copyState, setCopyState] = useState('');
  async function copyTitle() {
    try {
      await navigator.clipboard.writeText(title);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  }
  return <>
    <p>Search for this title in <a href={catalog.sourceUrl} target="_blank" rel="noopener noreferrer">AWS Builder Center <ArrowSquareOutIcon /></a>. Choose <strong>Request free sandbox environment</strong> above the title and sign in if prompted.</p>
    <div className="sandbox-title">
      <button type="button" onClick={copyTitle}><CopySimpleIcon size={16} /> Copy workshop title</button>
      <span role="status">{copyState === 'copied' ? 'Title copied' : copyState === 'manual' ? 'Select and copy the title below.' : ''}</span>
      {copyState === 'manual' && <input readOnly value={title} aria-label="Workshop title to copy" onFocus={event => event.target.select()} onClick={event => event.currentTarget.select()} />}
    </div>
    <p>Allow about 15 minutes for setup, sometimes up to an hour. The 8-hour session starts when the ready email arrives. AWS allows one request per week.</p>
  </>;
}

export function WorkshopAccess({ item, passport }) {
  return <details className="workshop-access">
    <summary><InfoIcon size={17} />{item.sandboxAvailable ? 'How to request a sandbox' : 'No sandbox listed · Check costs and setup'}</summary>
    <div>
      {item.sandboxAvailable && <SandboxRequest key={item.id} title={item.title} />}
      <p>Read the prerequisites first. Check the account, permissions and AWS Region the workshop uses.</p>
      <p>Using your own AWS account can incur charges. Follow the workshop’s cleanup steps and check for resources left running.</p>
      <CleanupButton item={item} passport={passport} />
      {passport.data.cleanup.includes(item.id) && <p role="status">Listed in My workshops. This is a personal checklist. You still need to remove resources in AWS.</p>}
      <a href="https://builder.aws.com/faq" target="_blank" rel="noopener noreferrer">AWS workshop and sandbox FAQ <ArrowSquareOutIcon /></a>
    </div>
  </details>;
}

const pages = [['saved', 'Saved'], ['recent', 'Recently opened'], ['completed', 'Completed'], ['cleanup', 'Cleanup']];
export function WorkshopLibrary({ passport, onPreview, onFind }) {
  const { data, temporary, record } = passport;
  const [tab, setTab] = useState(() => data.cleanup.length ? 'cleanup' : pages.find(([key]) => data[key].length)?.[0] || 'saved');
  return <section className="workshop-library" aria-label="My workshops">
    <div role="group" aria-label="Workshop activity" className="library-tabs">
      {pages.map(([key, name]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
        {name} <span>{data[key].length}</span>
      </button>)}
    </div>
    <p className="library-note">{temporary ? 'Storage is unavailable. Changes last until you leave this page.' : 'Stored in this browser. You mark your own completions here.'}</p>
    {tab === 'cleanup' && data.cleanup.length > 0 && <p className="library-note">Open the workshop and follow its cleanup steps in your AWS account. Removing a title here only updates this list.</p>}
    {!data[tab].length ? <div className="library-empty">
      {tab === 'recent' ? <ClockCounterClockwiseIcon /> : tab === 'completed' ? <CheckCircleIcon /> : <BookmarkSimpleIcon />}
      <p>{tab === 'cleanup' ? 'Add a workshop from its setup notes to track resources you want to clean up.' : tab === 'recent' ? 'Workshops you open on AWS appear here.' : tab === 'completed' ? 'Finished a lab? Mark it complete to keep it here.' : 'Save a workshop to come back to it later.'}</p>
      <button type="button" className="workshop-button" onClick={onFind}>Find a workshop</button>
    </div> : data[tab].map(id => {
      const item = workshops.get(id);
      return item && <article key={id} className="library-entry">
        {onPreview ? <button type="button" onClick={() => onPreview(item)}>{item.title}</button>
          : <a href={item.url} onClick={() => record('recent', id)} target="_blank" rel="noopener noreferrer">{item.title} <ArrowSquareOutIcon /></a>}
        <small>{workshopBrief(item)}</small>
        {tab === 'cleanup' ? <CleanupButton item={item} passport={passport} /> : <ProgressButtons item={item} passport={passport} />}
      </article>;
    })}
  </section>;
}
