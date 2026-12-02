import { useId, useState } from 'react'
import { getChatSourceLink, getChatSourcePreview } from '~/lib/chat_source_link'
import { remarkChatCitations, type InlineCitation } from '~/lib/remark_chat_citations'
import classNames from '~/lib/classNames'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ChatMessage } from '../../../types/chat'

export interface ChatMessageBubbleProps {
  message: ChatMessage
  fileBrowserUrl?: string
  kiwixUrl?: string
  // Offered on the latest answer when it was cut off at the length limit.
  onContinue?: () => void
}

function ChatSourcePreview({ src, caption }: { src: string; caption: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null

  return (
    <figure>
      <img
        src={src}
        alt={caption}
        loading="lazy"
        onError={() => setFailed(true)}
        className="max-h-96 max-w-full rounded border border-border-subtle bg-white object-contain"
      />
      <figcaption className="mt-1 text-xs text-text-secondary">{caption}</figcaption>
    </figure>
  )
}

export default function ChatMessageBubble({
  message,
  fileBrowserUrl,
  kiwixUrl,
  onContinue,
}: ChatMessageBubbleProps) {
  const citationId = useId()
  const sources = (message.sources ?? []).map((source, index) => ({
    source,
    id: `${citationId}-source-${index + 1}`,
    ...getChatSourceLink(source, window.location.origin, fileBrowserUrl, kiwixUrl),
  }))
  const inlineCitations = new Map<number, InlineCitation>()
  for (const { source, href, id } of sources) {
    if (source.citationNumber !== undefined) {
      inlineCitations.set(source.citationNumber, { href: href ?? `#${id}`, title: source.title })
    }
  }

  const previews =
    message.role === 'assistant' && !message.isStreaming
      ? (message.sources ?? [])
          .map((source) => getChatSourcePreview(source, window.location.origin, kiwixUrl))
          .filter((preview) => preview !== undefined)
          .slice(0, 3)
      : []

  return (
    <div
      className={classNames(
        'max-w-[70%] rounded-lg px-4 py-3',
        message.role === 'user' ? 'bg-desert-green text-white' : 'bg-surface-secondary text-text-primary'
      )}
    >
      {message.images && message.images.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2">
          {message.images.map((image) => (
            <img
              key={image.id}
              src={image.previewUrl}
              alt={image.name}
              className="max-h-64 w-full rounded-md bg-surface-primary/20 object-contain"
            />
          ))}
        </div>
      )}
      {message.isThinking && message.thinking && (
        <div className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-amber-700">
            <span>Reasoning</span>
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse inline-block" />
          </div>
          <div className="prose prose-xs max-w-none text-amber-900/80 max-h-32 overflow-y-auto">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.thinking}</ReactMarkdown>
          </div>
        </div>
      )}
      {!message.isThinking && message.thinking && (
        <details className="mb-3 rounded border border-border-subtle bg-surface-secondary text-xs">
          <summary className="cursor-pointer px-3 py-2 font-medium text-text-muted hover:text-text-primary select-none">
            {message.thinkingDuration !== undefined
              ? `Thought for ${message.thinkingDuration}s`
              : 'Reasoning'}
          </summary>
          <div className="px-3 pb-3 prose prose-xs max-w-none text-text-secondary max-h-48 overflow-y-auto border-t border-border-subtle pt-2">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.thinking}</ReactMarkdown>
          </div>
        </details>
      )}
      <div
        className={classNames(
          'break-words',
          message.role === 'assistant' ? 'prose prose-sm max-w-none' : 'whitespace-pre-wrap'
        )}
      >
        {message.role === 'assistant' ? (
          <ReactMarkdown
            remarkPlugins={[
              remarkGfm,
              [remarkChatCitations, inlineCitations, !message.isStreaming && !message.truncated],
            ]}
            components={{
              code: ({ node, className, children, ...props }: any) => {
                const isInline = !className?.includes('language-')
                if (isInline) {
                  return (
                    <code
                      className="bg-gray-800 text-gray-100 px-2 py-0.5 rounded font-mono text-sm"
                      {...props}
                    >
                      {children}
                    </code>
                  )
                }
                return (
                  <code
                    className="block bg-gray-800 text-gray-100 p-3 rounded-lg overflow-x-auto font-mono text-sm my-2"
                    {...props}
                  >
                    {children}
                  </code>
                )
              },
              p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
              ul: ({ children }) => <ul className="list-disc pl-5 mb-2">{children}</ul>,
              ol: ({ children }) => <ol className="list-decimal pl-5 mb-2">{children}</ol>,
              li: ({ children }) => <li className="mb-1">{children}</li>,
              h1: ({ children }) => <h1 className="text-xl font-bold mb-2">{children}</h1>,
              h2: ({ children }) => <h2 className="text-lg font-bold mb-2">{children}</h2>,
              h3: ({ children }) => <h3 className="text-base font-bold mb-2">{children}</h3>,
              blockquote: ({ children }) => (
                <blockquote className="border-l-4 border-border-default pl-4 italic my-2">
                  {children}
                </blockquote>
              ),
              a: ({ children, href, title }) => (
                <a
                  href={href}
                  title={title}
                  target={href?.startsWith(`#${citationId}-source-`) ? undefined : '_blank'}
                  rel="noopener noreferrer"
                  className="text-desert-green underline hover:text-desert-green/80"
                >
                  {children}
                </a>
              ),
            }}
          >
            {message.content}
          </ReactMarkdown>
        ) : (
          message.content
        )}
        {message.isStreaming && (
          <span className="inline-block w-2 h-4 ml-1 bg-current animate-pulse" />
        )}
      </div>
      {message.role === 'assistant' && message.truncated && !message.isStreaming && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2 text-xs text-text-secondary">
          <span>
            This answer hit the length limit and was cut off.
            {message.thinking && ' Thinking and the answer share this limit.'}
          </span>
          {onContinue && (
            <button
              type="button"
              onClick={onContinue}
              className="rounded border border-border-default px-2 py-0.5 font-medium text-desert-green hover:bg-surface-primary focus:outline-none focus:ring-2 focus:ring-desert-green"
            >
              Continue
            </button>
          )}
        </div>
      )}
      {previews.length > 0 && (
        <div className="mt-3 space-y-3">
          {previews.map((preview) => (
            <ChatSourcePreview key={preview.src} {...preview} />
          ))}
        </div>
      )}
      {message.role === 'assistant' && sources.length > 0 && (
        <div className="mt-3 border-t border-border-subtle pt-2 text-xs text-text-primary">
          <div className="mb-1 font-medium">Retrieved sources</div>
          <p className="mb-1 text-text-secondary">
            The assistant received these sources. Inline citations show which ones it referenced in the answer.
          </p>
          <ul className="space-y-0.5">
            {sources.map(({ source, id, href, unavailable }) => (
              <li key={id} id={id}>
                {source.citationNumber !== undefined && `[${source.citationNumber}] `}
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-desert-green underline hover:text-desert-green/80"
                  >
                    {source.title}
                  </a>
                ) : (
                  source.title
                )}
                {source.date && <span className="text-text-secondary"> ({source.date})</span>}
                {unavailable && <span className="text-text-secondary"> {unavailable}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div
        className={classNames(
          'text-xs mt-2',
          message.role === 'user' ? 'text-white/70' : 'text-text-muted'
        )}
      >
        {message.timestamp.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}
      </div>
    </div>
  )
}
