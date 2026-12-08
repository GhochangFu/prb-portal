import { fixtures } from '@prb/ui/fixtures';

export default function GalleryHome() {
  const names = Object.keys(fixtures).sort();
  return (
    <div className="rb-root">
      <main id="main" className="rb-page">
        <h1>WBPRB UI gallery</h1>
        {names.length === 0 ? (
          <p>No fixtures.</p>
        ) : (
          <ul>
            {names.map((name) => (
              <li key={name}>
                <a href={`/${name}`}>{name}</a>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
