import { JSONContent } from '@tiptap/core';
import { Fragment } from 'react';

import { CitationTagText } from '@colanode/ui/components/assistant/citation-tag-text';

interface TextRendererProps {
  node: JSONContent;
}

export const TextRenderer = ({ node }: TextRendererProps) => {
  const text = node.text ?? '';
  return (
    <Fragment>
      <CitationTagText text={text} />
    </Fragment>
  );
};
