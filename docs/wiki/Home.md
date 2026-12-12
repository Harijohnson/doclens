# DocLens user guide

[README and install](../../README.md) · [Architecture and API](Architecture.md) · [Operations](Operations.md) · [Security](../../SECURITY.md)

## Add and select documents

Use the paperclip **Upload documents** action in the chat composer or the **Add sources** button in the Sources sidebar. You can also drop PDFs or text files into the Sources section. Uploads can finish independently. Check the status beside a source while DocLens indexes it. A ready source can be used in a question.

Select or clear a document using its filename or checkbox. The checkbox above the list selects or clears all ready sources, and the count shows how many are selected. The composer displays the scope that will apply to the next question. On a smaller screen, tap **DocLens** to open the sidebar. Chats and Sources each scroll independently when their lists grow.

## Ask questions and check evidence

| Goal | Action |
| --- | --- |
| Search the whole library | Choose **All ready sources** in the composer’s scope menu. |
| Search a subset | Select ready files under Sources, or choose **Search source** from a file’s three-dot menu. |
| Read the evidence | Expand **Retrieved evidence** or open a citation in the answer. The reader shows the passage with its page or paragraph locator and any previous or next indexed chunk. |
| Ask about one passage | Open a citation and choose **Ask about this passage**. The composer shows the passage locator until you clear or change the scope. |
| Compare papers | Choose **Compare sources** in a source’s action menu or **Compare two sources** in the scope menu. Pick two ready sources, then ask a particular question about both. |

A question can show evidence before the answer finishes. If the answer shows an evidence gap, read the available passages and check whether the source or question scope needs to change. Some previews can be relevant to the search without being used in the final answer.

## Use multiple chats

Choose **New chat** in the Chats section. The first submitted question supplies the title. Select an earlier chat in the sidebar to pick up its conversation. Chats share the source library and keep separate question history. Drafts are kept by chat in browser session storage.

Removing a file from Sources affects the shared library. The confirmation explains that answers depending on that source are cleared across chats. Original questions and files on your computer remain available. [Data retention](../../SECURITY.md#removal-and-retention)

## Try the fictional sample notebook

1. In Sources, choose **Try sample sources** while the library has no ready sources.
2. Ask “How many word pairs did each group recall after seven days?”
3. Open a citation and read the cited passage. Choose **Ask about this passage** and ask “Did they test again after a month?”
4. Choose **Compare sources** on one of the PDFs, select the other study, and ask how each tested delayed recall.

The [fixture expectations](../../eval/cases.json) show the intended answers and locations. The [evaluation results](../../eval/RESULTS.md) describe where the model missed or selected incomplete evidence.
