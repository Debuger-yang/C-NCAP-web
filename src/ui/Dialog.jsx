import React, {useEffect, useRef} from 'react';

export function Dialog({title, onClose, children}) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog id="detail" ref={ref} aria-labelledby="detail-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="dialog-head">
        <h2 id="detail-title">{title}</h2>
        <button type="button" id="close-detail" onClick={onClose}>关闭</button>
      </div>
      <div id="detail-body">{children}</div>
    </dialog>
  );
}
