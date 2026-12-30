import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
export default function NotePreview({ body }: { body: string }) {
  return (
    <Markdown
      remarkPlugins={[gfm]}
      skipHtml
      components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ children }) => <span>{children}</span> }}
    >
      {body}
    </Markdown>
  )
}
