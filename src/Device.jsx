// The design's phone frame for hand-written screens (full screen on a real phone, see global.css).
import React from 'react';

export default function Device({ children }) {
  return (
    <div className="stage" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>
      <div className="device" style={{ width: 390, height: 844, borderRadius: 56, background: '#050505', padding: 10, boxShadow: '0 40px 90px rgba(0,0,0,.22),0 0 0 1.5px #2a2a2a', flex: 'none' }}>
        <div className="screen" style={{ position: 'relative', width: '100%', height: '100%', borderRadius: 46, overflow: 'hidden', background: '#111', color: '#f5f5f4' }}>
          {children}
        </div>
      </div>
    </div>
  );
}

