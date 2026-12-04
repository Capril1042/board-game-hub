import { useId, type Ref } from 'react'

interface TextFieldProps {
  readonly label: string
  readonly name: string
  readonly value: string
  readonly onChange: (value: string) => void
  /** Shown under the input, which is then marked invalid and described by it. */
  readonly error?: string | undefined
  readonly placeholder?: string | undefined
  readonly autoComplete?: string | undefined
  readonly autoCapitalize?: string | undefined
  readonly ref?: Ref<HTMLInputElement> | undefined
}

/**
 * A labelled single-line text input with an optional error message.
 *
 * No `maxLength` attribute on purpose: browsers count UTF-16 units, while the backend's limits
 * count code points, so an emoji would hit the browser's limit early. Length is checked on submit.
 */
export function TextField({ label, name, value, onChange, error, placeholder, autoComplete, autoCapitalize, ref }: TextFieldProps) {
  const id = useId()
  const errorId = `${id}-error`

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-cream-200">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        name={name}
        type="text"
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoCapitalize={autoCapitalize}
        spellCheck={false}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : errorId}
        className="w-full rounded-xl border border-white/10 bg-night-900/70 px-4 py-3 text-cream-50 shadow-[inset_0_1px_2px_rgb(0_0_0/0.35)] transition placeholder:text-cream-400/50 hover:border-white/20 focus-visible:border-accent-400/70 aria-invalid:border-danger-400/80"
      />
      {error !== undefined && (
        <p id={errorId} className="text-sm text-danger-300">
          {error}
        </p>
      )}
    </div>
  )
}
