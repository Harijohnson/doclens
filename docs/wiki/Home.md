# DocLens user guide

[README and install](../../README.md) · [Architecture and API](Architecture.md) · [Operations](Operations.md) · [Security](../../SECURITY.md)

## Add and select documents

Use the paperclip **Upload documents** action in the chat composer or the upload button in **Documents**. You can also drop PDFs or text files into the Documents section. Uploads can finish independently. Check the status beside a document while DocLens indexes it. A ready document can be used in a question.

Select or clear a document using its filename or checkbox. The checkbox above the list selects or clears all ready documents, and the count shows how many are selected. The composer displays the scope that will apply to the next question. On a smaller screen, tap **DocLens** to open the sidebar. Chat history and Documents each scroll independently when their lists grow.

## Ask questions and check evidence

| Goal | Action |
| --- | --- |
| Search the whole library | Choose **All ready documents** in the composer’s search menu. |
| Search a subset | Select ready files under Documents, or choose **Ask about this document** from a file’s three-dot menu. |
| Read the evidence | Select a link icon in the answer. Evidence highlights the cited source text. Use **Open PDF page** to jump to that page in the original PDF, or read the original TXT paragraph in the panel. |
| Ask about one passage | Open a link and choose **Ask about this passage**. The composer shows the passage locator until you change the search. |
| Compare papers | Choose **Compare documents** in a document’s action menu or **Compare two documents** in the search menu. Pick two ready documents, then ask a particular question about both. |

Use **Review passages** while an answer is processing to open matching passages. The finished answer links to its cited passages; review whether they support the written answer. If the answer reports an evidence gap, check the document selection and try a more specific question.

Older documents may show a saved excerpt and a message asking for the original. Upload the same file again and reopen the citation to restore the PDF link or original TXT context. The restored file keeps its existing source and citation IDs.

## Use multiple chats

Choose **New chat** in Chat history. The first submitted question supplies the title. Select an earlier chat in the sidebar to pick up its conversation. Chats share the document library and keep separate question history. Drafts are kept by chat in browser session storage.

Removing a file from Documents affects the shared library. The confirmation explains that answers depending on that document are cleared across chats. Original questions and files on your computer remain available. [Data retention](../../SECURITY.md#removal-and-retention)

## Try the fictional sample notebook

1. In Documents, choose **Try example documents** while the library has no ready documents.
2. Ask “How many word pairs did each group recall after seven days?”
3. Open a link in the answer and read the highlighted text. Choose **Ask about this passage** and ask “Did they test again after a month?”
4. Choose **Compare documents** on one of the PDFs, select the other study, and ask how each tested delayed recall.

The [fixture expectations](../../eval/cases.json) show the intended answers and locations. The [evaluation results](../../eval/RESULTS.md) describe where the model missed or selected incomplete evidence.
