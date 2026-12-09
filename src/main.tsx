import { createRoot } from 'react-dom/client';
createRoot(document.getElementById('root')!).render(
  <main style={{maxWidth:560,margin:'16vh auto',padding:24,fontFamily:'system-ui',color:'#163e2c'}}>
    <h1>Mess Register is briefly offline</h1>
    <p>We’re updating account permissions. Please come back in a few minutes.</p>
    <button type="button" onClick={() => window.location.reload()}>Check again</button>
  </main>
);
