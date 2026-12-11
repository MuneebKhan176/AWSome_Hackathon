import { useState } from 'react';

const tracks = [
  { name: 'Orders', message: 'Bhai 20 suit kal tak Lahore bhej dena', task: 'Dispatch 20 suits to Lahore', meta: 'Due tomorrow' },
  { name: 'Customers', message: 'Parcel abhi tak nahi mila, kab aye ga?', task: 'Reply with delivery status', meta: 'Complaint, urgent' },
  { name: 'Growth', message: 'Wholesale rate kya hai 100 piece ka?', task: 'Send quote for 100 pieces', meta: 'New lead' },
  { name: 'Team', message: 'Sir kal main late aunga', task: 'Update tomorrow’s shift', meta: 'Needs your approval' },
];

export default function Landing({ signedIn }) {
  const [active, setActive] = useState(0);
  const t = tracks[active];
  return (
    <div className="mx-auto max-w-6xl px-6">
      <header className="flex items-center justify-between py-6">
        <b className="text-xl">Karobar<span className="text-saffron">.</span></b>
        <nav className="flex items-center gap-5">
          {!signedIn && <a href="#login">Log in</a>}
          <a className="btn" href={signedIn ? '#dashboard' : '#signup'}>{signedIn ? 'Open dashboard' : 'Sign up'}</a>
        </nav>
      </header>

      <main className="grid items-center gap-12 py-12 md:grid-cols-2 md:py-24">
        <div>
          <h1 className="text-6xl font-extrabold leading-[0.95] md:text-8xl">Karobar, <span className="block text-saffron">Redefined.</span></h1>
          <p className="mt-6 max-w-md text-lg text-neutral-300">Technology that runs the business behind the business, built for small teams in Pakistan who live on WhatsApp.</p>
          <a className="btn mt-8" href={signedIn ? '#dashboard' : '#signup'}>{signedIn ? 'Open dashboard' : 'Create your account'}</a>
        </div>

        <section aria-label="Example preview" className="rounded-2xl border border-neutral-800 p-5">
          <div className="flex flex-wrap gap-2">
            {tracks.map((item, i) => (
              <button key={item.name} onClick={() => setActive(i)} aria-pressed={i === active}
                className={`cursor-pointer rounded-full px-4 py-2 text-sm ${i === active ? 'bg-saffron text-black' : 'bg-neutral-900'}`}>
                {item.name}
              </button>
            ))}
          </div>
          <p className="mt-8 w-fit max-w-[85%] rounded-2xl rounded-bl-none bg-neutral-800 p-4">{t.message}</p>
          <div className="ml-auto mt-4 max-w-[85%] border-l-4 border-saffron bg-neutral-950 p-4">
            <p className="font-semibold">{t.task}</p>
            <p className="text-sm text-saffron">{t.meta}</p>
          </div>
          <p className="mt-6 text-xs text-neutral-500">Sample data showing the planned idea. This feature is not built yet.</p>
        </section>
      </main>
    </div>
  );
}
