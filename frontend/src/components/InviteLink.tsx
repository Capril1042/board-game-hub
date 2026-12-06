import { useId, useRef, useState } from 'react'

import { gameNightPath } from '../app/gameNightNavigation'

interface InviteLinkProps {
  /** The canonical share code of the game night whose page this is. */
  readonly shareCode: string
}

type CopyState = 'idle' | 'copied' | 'failed'

const COPIED = 'Copied'
const COPY_FAILED = 'Couldn’t copy automatically. Select the link above and copy it.'

/**
 * The game night's invitation link, `{origin}/g/{CODE}`, with a "Copy invite link" button.
 *
 * The link is built from the page's origin and the public share code only; it holds no session
 * value. It is shown in a read-only field, so it can always be selected and copied by hand. When
 * the Clipboard API is missing or refuses, the field is selected and a message says to copy it
 * manually; "Copied" is shown only after the clipboard accepted the text.
 */
export function InviteLink({ shareCode }: InviteLinkProps) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const url = `${window.location.origin}${gameNightPath(shareCode)}`

  async function handleCopy() {
    // Clear first, so copying again announces the message again.
    setCopyState('idle')
    try {
      // The DOM types say it always exists, but browsers leave navigator.clipboard undefined outside
      // secure contexts (plain http), so read it as optional and check.
      const { clipboard } = navigator as Partial<Navigator>
      if (clipboard === undefined) {
        throw new Error('Clipboard unavailable')
      }
      await clipboard.writeText(url)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
      // Ready for a manual copy.
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-xs font-medium tracking-wide text-cream-400 uppercase">
        Invite link
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        readOnly
        value={url}
        onFocus={(event) => {
          event.currentTarget.select()
        }}
        className="w-full min-w-0 rounded-xl border border-white/10 bg-night-900/60 px-3 py-2 text-sm text-cream-100 focus:border-accent-400/60 focus:ring-2 focus:ring-accent-400/30 focus:outline-none"
      />
      <button
        type="button"
        onClick={() => {
          void handleCopy()
        }}
        className="min-h-11 rounded-pill border border-accent-400/50 px-4 py-2 text-sm font-semibold text-accent-300 transition hover:bg-accent-400/15 active:scale-[0.98] sm:self-start"
      >
        Copy invite link
      </button>
      {/* Always mounted, so each new message is announced. */}
      <p
        role="status"
        className={`min-h-5 text-sm break-words ${copyState === 'failed' ? 'text-danger-300' : 'text-success-400'}`}
      >
        {copyState === 'copied' ? COPIED : copyState === 'failed' ? COPY_FAILED : ''}
      </p>
    </div>
  )
}
