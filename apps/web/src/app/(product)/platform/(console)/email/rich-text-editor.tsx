'use client';

import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { useEffect } from 'react';

type Props = {
  id: string;
  label: string;
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
};

export function RichTextEditor({ id, label, value, onChange, disabled }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: { rel: 'noopener noreferrer' },
      }),
    ],
    content: value || '<p></p>',
    editable: !disabled,
    immediatelyRender: false,
    onUpdate: ({ editor: ed }) => {
      onChange(ed.getHTML());
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    if (!editor) return;
    const current = editor.getHTML();
    if (value !== current && value !== undefined) {
      editor.commands.setContent(value || '<p></p>', { emitUpdate: false });
    }
    // Only sync when value changes from outside (load/reset).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional external sync
  }, [value, editor]);

  function setLink() {
    if (!editor) return;
    const prev = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Link URL', prev ?? 'https://');
    if (url === null) return;
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  }

  return (
    <div className="ms-rte">
      <label className="ms-label" htmlFor={id}>
        {label}
      </label>
      <div className="ms-rte-toolbar" role="toolbar" aria-label={`${label} formatting`}>
        <button
          type="button"
          className="ms-rte-btn"
          disabled={disabled || !editor}
          onClick={() => editor?.chain().focus().toggleBold().run()}
          aria-pressed={editor?.isActive('bold')}
        >
          Bold
        </button>
        <button
          type="button"
          className="ms-rte-btn"
          disabled={disabled || !editor}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
          aria-pressed={editor?.isActive('italic')}
        >
          Italic
        </button>
        <button
          type="button"
          className="ms-rte-btn"
          disabled={disabled || !editor}
          onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
          aria-pressed={editor?.isActive('heading', { level: 2 })}
        >
          H2
        </button>
        <button
          type="button"
          className="ms-rte-btn"
          disabled={disabled || !editor}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
          aria-pressed={editor?.isActive('bulletList')}
        >
          List
        </button>
        <button type="button" className="ms-rte-btn" disabled={disabled || !editor} onClick={setLink}>
          Link
        </button>
        <button
          type="button"
          className="ms-rte-btn"
          disabled={disabled || !editor}
          onClick={() => editor?.chain().focus().undo().run()}
        >
          Undo
        </button>
      </div>
      <EditorContent editor={editor} id={id} className="ms-rte-surface" />
    </div>
  );
}
