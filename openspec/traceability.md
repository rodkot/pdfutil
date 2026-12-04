# Requirement traceability

Each row connects a canonical requirement to the files that implement it and the tests or operational checks that exercise it. Search for a repository path to find its requirements. The deployment rows include checks performed by the Ansible playbook.

The historical links index the 40 commits through [814a75e](/rodkot/pdfutil/commit/814a75ed62905b6b882fbf0263b397f89b03ce9d). Subsequent commits carry the OpenSpec trailer described in the contributor guide. [Contributor guide](../CONTRIBUTING.md)

## Document workspace

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Document input and names](specs/document-workspace/spec.md#requirement-document-input-and-names) | [App.tsx](../apps/web/src/App.tsx), [clipboard.ts](../apps/web/src/ui/clipboard.ts), [documents.ts](../apps/web/src/store/documents.ts) | [clipboard.spec.ts](../apps/web/e2e/clipboard.spec.ts), [rename.spec.ts](../apps/web/e2e/rename.spec.ts) | [18d15d1](/rodkot/pdfutil/commit/18d15d19a033210048edcab9648e4763e9e37268), [e47f5eb](/rodkot/pdfutil/commit/e47f5eba133b219396e3ce61f8021fa591c248b8) |
| [Document edit history](specs/document-workspace/spec.md#requirement-document-edit-history) | [documents.ts](../apps/web/src/store/documents.ts), [worker.ts](../apps/web/src/engine/worker.ts) | [documents.test.ts](../apps/web/src/store/documents.test.ts), [viewer.spec.ts](../apps/web/e2e/viewer.spec.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [afb4ef3](/rodkot/pdfutil/commit/afb4ef3e23e9c99d1e6a20ba979d21f6ffaa646d) |
| [Tool discovery and first use](specs/document-workspace/spec.md#requirement-tool-discovery-and-first-use) | [registry.ts](../apps/web/src/tools/registry.ts), [CommandPalette.tsx](../apps/web/src/ui/CommandPalette.tsx), [theme.ts](../apps/web/src/ui/theme.ts), [index.ts](../apps/web/src/i18n/index.ts), [Tour.tsx](../apps/web/src/ui/Tour.tsx), [WhatsNew.tsx](../apps/web/src/ui/WhatsNew.tsx) | [viewer.spec.ts](../apps/web/e2e/viewer.spec.ts), [themes.spec.ts](../apps/web/e2e/themes.spec.ts), [tour.spec.ts](../apps/web/e2e/tour.spec.ts), [whatsnew.spec.ts](../apps/web/e2e/whatsnew.spec.ts) | [2a93efb](/rodkot/pdfutil/commit/2a93efbc5997e65dac962e5b7956e38f6e2913ba), [657405c](/rodkot/pdfutil/commit/657405c5aaa944cdb8c3d7d88c6b2456d7b25d26), [8e802b7](/rodkot/pdfutil/commit/8e802b70a2fe02d4efb93e2e570b31ef04de88e9) |

## PDF viewer

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Page rendering and layouts](specs/pdf-viewer/spec.md#requirement-page-rendering-and-layouts) | [Viewer.tsx](../apps/web/src/viewer/Viewer.tsx), [PageView.tsx](../apps/web/src/viewer/PageView.tsx), [Presentation.tsx](../apps/web/src/viewer/Presentation.tsx), [worker.ts](../apps/web/src/engine/worker.ts) | [viewer.spec.ts](../apps/web/e2e/viewer.spec.ts), [viewmodes.spec.ts](../apps/web/e2e/viewmodes.spec.ts), [shading.spec.ts](../apps/web/e2e/shading.spec.ts) | [b2e8499](/rodkot/pdfutil/commit/b2e8499d127dfb8a0c0704b9b05fcdb0ddbeb95f), [64282a4](/rodkot/pdfutil/commit/64282a4ebf1203de46ff6b3da52b74bdea993cc4), [6d69a29](/rodkot/pdfutil/commit/6d69a299fb28239486db126f3e82cbc7d7129d31), [1e158a9](/rodkot/pdfutil/commit/1e158a96a62d22387c50a79cda6b6c8b9992e235), [ad1636b](/rodkot/pdfutil/commit/ad1636bc3a23ad4347d633b00303d659e4187420) |
| [Text search and navigation](specs/pdf-viewer/spec.md#requirement-text-search-and-navigation) | [search.ts](../apps/web/src/store/search.ts), [navigation.ts](../apps/web/src/viewer/navigation.ts), [PageView.tsx](../apps/web/src/viewer/PageView.tsx), [Sidebar.tsx](../apps/web/src/viewer/Sidebar.tsx) | [viewer.spec.ts](../apps/web/e2e/viewer.spec.ts), [bookmarks.spec.ts](../apps/web/e2e/bookmarks.spec.ts) | [057b508](/rodkot/pdfutil/commit/057b508812c434e3f5eb6c00b74faeef854426d4), [403ef57](/rodkot/pdfutil/commit/403ef576e30d912ea2b9f70cff5603413223b16c) |
| [Outline attachments and layers](specs/pdf-viewer/spec.md#requirement-outline-attachments-and-layers) | [outlineEdit.ts](../apps/web/src/viewer/outlineEdit.ts), [DocPanels.tsx](../apps/web/src/viewer/DocPanels.tsx), [pageops.ts](../apps/web/src/engine/pageops.ts) | [bookmarks.spec.ts](../apps/web/e2e/bookmarks.spec.ts), [docpanels.spec.ts](../apps/web/e2e/docpanels.spec.ts) | [057b508](/rodkot/pdfutil/commit/057b508812c434e3f5eb6c00b74faeef854426d4), [ad1636b](/rodkot/pdfutil/commit/ad1636bc3a23ad4347d633b00303d659e4187420) |

## Page operations

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Page assembly and splitting](specs/page-operations/spec.md#requirement-page-assembly-and-splitting) | [registry.ts](../apps/web/src/tools/registry.ts), [specs.ts](../apps/web/src/tools/dialogs/specs.ts), [ranges.ts](../apps/web/src/tools/ranges.ts), [ops.ts](../apps/web/src/engine/ops.ts) | [ops.test.ts](../apps/web/src/engine/ops.test.ts), [client-tools.spec.ts](../apps/web/e2e/client-tools.spec.ts), [viewer.spec.ts](../apps/web/e2e/viewer.spec.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [906cc5f](/rodkot/pdfutil/commit/906cc5f53222c59c3845825d57dd7fdb4c522040) |
| [Insert and transfer selected pages](specs/page-operations/spec.md#requirement-insert-and-transfer-selected-pages) | [specs.ts](../apps/web/src/tools/dialogs/specs.ts), [ops.ts](../apps/web/src/engine/ops.ts), [ClientToolDialog.tsx](../apps/web/src/tools/dialogs/ClientToolDialog.tsx) | [pages-transfer.spec.ts](../apps/web/e2e/pages-transfer.spec.ts) | [0244803](/rodkot/pdfutil/commit/024480331ccb9ffdc27ddb0dface5b393b708719), [403ef57](/rodkot/pdfutil/commit/403ef576e30d912ea2b9f70cff5603413223b16c) |
| [Page layout and marks](specs/page-operations/spec.md#requirement-page-layout-and-marks) | [pageops.ts](../apps/web/src/engine/pageops.ts), [specs.ts](../apps/web/src/tools/dialogs/specs.ts) | [pageops.test.ts](../apps/web/src/engine/pageops.test.ts), [client-tools.spec.ts](../apps/web/e2e/client-tools.spec.ts) | [906cc5f](/rodkot/pdfutil/commit/906cc5f53222c59c3845825d57dd7fdb4c522040) |

## Content editing

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Paragraph editing and replacement](specs/content-editing/spec.md#requirement-paragraph-editing-and-replacement) | [EditView.tsx](../apps/web/src/edit/EditView.tsx), [textedit.ts](../apps/web/src/engine/textedit.ts) | [textedit.test.ts](../apps/web/src/engine/textedit.test.ts), [edit.spec.ts](../apps/web/e2e/edit.spec.ts), [move.spec.ts](../apps/web/e2e/move.spec.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [28a9eb2](/rodkot/pdfutil/commit/28a9eb2d80869e2d8a50f8499ff203fe21fc9e9b) |
| [Image editing](specs/content-editing/spec.md#requirement-image-editing) | [pageops.ts](../apps/web/src/engine/pageops.ts), [PageObjectsTab.tsx](../apps/web/src/inspect/PageObjectsTab.tsx), [EditView.tsx](../apps/web/src/edit/EditView.tsx) | [pageops.test.ts](../apps/web/src/engine/pageops.test.ts), [move.spec.ts](../apps/web/e2e/move.spec.ts), [docpanels.spec.ts](../apps/web/e2e/docpanels.spec.ts) | [a63ef65](/rodkot/pdfutil/commit/a63ef6533b18be0964ee4307b7905b827fd44ed8), [28a9eb2](/rodkot/pdfutil/commit/28a9eb2d80869e2d8a50f8499ff203fe21fc9e9b) |
| [Redaction review and removal](specs/content-editing/spec.md#requirement-redaction-review-and-removal) | [RedactView.tsx](../apps/web/src/redact/RedactView.tsx), [ops.ts](../apps/web/src/engine/ops.ts) | [redact.spec.ts](../apps/web/e2e/redact.spec.ts) | [e0cbb7e](/rodkot/pdfutil/commit/e0cbb7e414cb3ad8b122ed91c10bb992d826e7a9) |

## Annotations and forms

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Markup and threaded comments](specs/annotations-and-forms/spec.md#requirement-markup-and-threaded-comments) | [AnnotationLayer.tsx](../apps/web/src/annotate/AnnotationLayer.tsx), [AnnotateView.tsx](../apps/web/src/annotate/AnnotateView.tsx), [annots.ts](../apps/web/src/engine/annots.ts) | [annots.test.ts](../apps/web/src/engine/annots.test.ts), [annotate.spec.ts](../apps/web/e2e/annotate.spec.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90) |
| [Form values and flattening](specs/annotations-and-forms/spec.md#requirement-form-values-and-flattening) | [FormsView.tsx](../apps/web/src/forms/FormsView.tsx), [annots.ts](../apps/web/src/engine/annots.ts) | [forms.spec.ts](../apps/web/e2e/forms.spec.ts), [annots.test.ts](../apps/web/src/engine/annots.test.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90) |
| [XFDF interchange](specs/annotations-and-forms/spec.md#requirement-xfdf-interchange) | [xfdf.ts](../apps/web/src/engine/xfdf.ts), [xfdfFiles.ts](../apps/web/src/annotate/xfdfFiles.ts) | [xfdf.test.ts](../apps/web/src/engine/xfdf.test.ts), [xfdf.spec.ts](../apps/web/e2e/xfdf.spec.ts) | [ad1636b](/rodkot/pdfutil/commit/ad1636bc3a23ad4347d633b00303d659e4187420) |

## Document comparison

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Text formatting and page alignment](specs/document-comparison/spec.md#requirement-text-formatting-and-page-alignment) | [diff.ts](../apps/web/src/compare/diff.ts), [extract.ts](../apps/web/src/compare/extract.ts), [run.ts](../apps/web/src/compare/run.ts) | [diff.test.ts](../apps/web/src/compare/diff.test.ts), [run.test.ts](../apps/web/src/compare/run.test.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90) |
| [Visual and structural differences](specs/document-comparison/spec.md#requirement-visual-and-structural-differences) | [visual.ts](../apps/web/src/compare/visual.ts), [structure.ts](../apps/web/src/compare/structure.ts), [snapshot.ts](../apps/web/src/compare/snapshot.ts), [CompareView.tsx](../apps/web/src/compare/CompareView.tsx) | [visual.test.ts](../apps/web/src/compare/visual.test.ts), [structure.test.ts](../apps/web/src/compare/structure.test.ts), [compare.spec.ts](../apps/web/e2e/compare.spec.ts) | [e0cbb7e](/rodkot/pdfutil/commit/e0cbb7e414cb3ad8b122ed91c10bb992d826e7a9), [ad1636b](/rodkot/pdfutil/commit/ad1636bc3a23ad4347d633b00303d659e4187420), [75abdfd](/rodkot/pdfutil/commit/75abdfdcfddc6d152d68cb1fcac9de12367506df) |
| [Review and export differences](specs/document-comparison/spec.md#requirement-review-and-export-differences) | [CompareView.tsx](../apps/web/src/compare/CompareView.tsx), [store.ts](../apps/web/src/compare/store.ts), [report.ts](../apps/web/src/compare/report.ts) | [compare.spec.ts](../apps/web/e2e/compare.spec.ts), [report.test.ts](../apps/web/src/compare/report.test.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [afb4ef3](/rodkot/pdfutil/commit/afb4ef3e23e9c99d1e6a20ba979d21f6ffaa646d) |

## Document inspection

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Resources and page objects](specs/document-inspection/spec.md#requirement-resources-and-page-objects) | [inspect.ts](../apps/web/src/inspect/inspect.ts), [pageObjects.ts](../apps/web/src/inspect/pageObjects.ts), [InspectView.tsx](../apps/web/src/inspect/InspectView.tsx) | [inspect.test.ts](../apps/web/src/inspect/inspect.test.ts), [inspect.spec.ts](../apps/web/e2e/inspect.spec.ts), [objects.spec.ts](../apps/web/e2e/objects.spec.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [53a8711](/rodkot/pdfutil/commit/53a871172dc181c6469cb89d856728ea9beda511) |
| [Font handoff](specs/document-inspection/spec.md#requirement-font-handoff) | [fontutil.ts](../apps/web/src/inspect/fontutil.ts), [InspectView.tsx](../apps/web/src/inspect/InspectView.tsx), [inspect.ts](../apps/web/src/inspect/inspect.ts) | [fontutil.spec.ts](../apps/web/e2e/fontutil.spec.ts), [inspect.test.ts](../apps/web/src/inspect/inspect.test.ts) | [a63ef65](/rodkot/pdfutil/commit/a63ef6533b18be0964ee4307b7905b827fd44ed8), [bb11b39](/rodkot/pdfutil/commit/bb11b396f242790d9588de7d92d1f492516f1fc4), [ad2ce51](/rodkot/pdfutil/commit/ad2ce515f33054417b26f39bc697526fbbc6bb38) |
| [Colour and accessibility checks](specs/document-inspection/spec.md#requirement-colour-and-accessibility-checks) | [icc.ts](../apps/web/src/engine/icc.ts), [a11y.ts](../apps/web/src/engine/a11y.ts), [InspectView.tsx](../apps/web/src/inspect/InspectView.tsx) | [icc.test.ts](../apps/web/src/engine/icc.test.ts), [a11y.test.ts](../apps/web/src/engine/a11y.test.ts), [colour.spec.ts](../apps/web/e2e/colour.spec.ts) | [40f82a5](/rodkot/pdfutil/commit/40f82a5ed69878736b929587c5dad8c33e30f89c), [f78e3d3](/rodkot/pdfutil/commit/f78e3d358942ca87684286e86cf1367d76763359) |

## PDF/A validation

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Profile validation and rule evidence](specs/pdfa-validation/spec.md#requirement-profile-validation-and-rule-evidence) | [validate.py](../services/pdfutil/tools/validate.py), [config.py](../services/pdfutil/config.py) | [test_validate.py](../services/tests/test_validate.py) | [814a75e](/rodkot/pdfutil/commit/814a75ed62905b6b882fbf0263b397f89b03ce9d) |
| [Report scope and consent](specs/pdfa-validation/spec.md#requirement-report-scope-and-consent) | [PdfaTab.tsx](../apps/web/src/inspect/PdfaTab.tsx), [pdfa.ts](../apps/web/src/inspect/pdfa.ts), [api.ts](../apps/web/src/server/api.ts) | [pdfa.spec.ts](../apps/web/e2e/pdfa.spec.ts), [PdfaTab.test.ts](../apps/web/src/inspect/PdfaTab.test.ts) | [814a75e](/rodkot/pdfutil/commit/814a75ed62905b6b882fbf0263b397f89b03ce9d) |

## Digital signatures

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Incremental PDF signing and verification](specs/digital-signatures/spec.md#requirement-incremental-pdf-signing-and-verification) | [prepare.ts](../apps/web/src/sign/prepare.ts), [cms.ts](../apps/web/src/sign/cms.ts), [pkcs12.ts](../apps/web/src/sign/pkcs12.ts), [api.py](../services/pdfutil/api.py) | [sign.test.ts](../apps/web/src/sign/sign.test.ts), [pkcs12.test.ts](../apps/web/src/sign/pkcs12.test.ts), [test_api.py](../services/tests/test_api.py), [sign.spec.ts](../apps/web/e2e/sign.spec.ts) | [e0cbb7e](/rodkot/pdfutil/commit/e0cbb7e414cb3ad8b122ed91c10bb992d826e7a9) |
| [GOST keys file signatures and trust](specs/digital-signatures/spec.md#requirement-gost-keys-file-signatures-and-trust) | [gost.ts](../apps/web/src/sign/gost.ts), [cryptoPro.ts](../apps/web/src/sign/cryptoPro.ts), [chain.ts](../apps/web/src/sign/chain.ts), [sig.ts](../apps/web/src/sign/sig.ts), [trust.ts](../apps/web/src/sign/trust.ts) | [gost.test.ts](../apps/web/src/sign/gost.test.ts), [gostsign.test.ts](../apps/web/src/sign/gostsign.test.ts), [gost.spec.ts](../apps/web/e2e/gost.spec.ts) | [40f82a5](/rodkot/pdfutil/commit/40f82a5ed69878736b929587c5dad8c33e30f89c), [6ee1b63](/rodkot/pdfutil/commit/6ee1b6320b2302afeff5751969a2207319efa3e8) |
| [Handwriting and facsimiles](specs/digital-signatures/spec.md#requirement-handwriting-and-facsimiles) | [handwriting.ts](../apps/web/src/sign/handwriting.ts), [FacsimileView.tsx](../apps/web/src/facsimile/FacsimileView.tsx), [store.ts](../apps/web/src/facsimile/store.ts), [image.ts](../apps/web/src/facsimile/image.ts) | [handwriting.spec.ts](../apps/web/e2e/handwriting.spec.ts), [facsimile.spec.ts](../apps/web/e2e/facsimile.spec.ts) | [ad1636b](/rodkot/pdfutil/commit/ad1636bc3a23ad4347d633b00303d659e4187420), [37eca8d](/rodkot/pdfutil/commit/37eca8dfae90058da2d70c60dd33dae17d422b8a) |

## Conversion and batch

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Browser conversions](specs/conversion-and-batch/spec.md#requirement-browser-conversions) | [convert.ts](../apps/web/src/engine/convert.ts), [docx.ts](../apps/web/src/convert/docx.ts), [pptx.ts](../apps/web/src/engine/pptx.ts), [specs.ts](../apps/web/src/tools/dialogs/specs.ts) | [convert.test.ts](../apps/web/src/engine/convert.test.ts), [docx.test.ts](../apps/web/src/convert/docx.test.ts), [pptx.test.ts](../apps/web/src/engine/pptx.test.ts), [word.spec.ts](../apps/web/e2e/word.spec.ts) | [906cc5f](/rodkot/pdfutil/commit/906cc5f53222c59c3845825d57dd7fdb4c522040), [f78e3d3](/rodkot/pdfutil/commit/f78e3d358942ca87684286e86cf1367d76763359), [b4f1d4a](/rodkot/pdfutil/commit/b4f1d4ac2cc239aa36523eaac30b544b21f1f658) |
| [Local file maintenance](specs/conversion-and-batch/spec.md#requirement-local-file-maintenance) | [convert.ts](../apps/web/src/engine/convert.ts), [specs.ts](../apps/web/src/tools/dialogs/specs.ts) | [convert.test.ts](../apps/web/src/engine/convert.test.ts), [client-tools.spec.ts](../apps/web/e2e/client-tools.spec.ts) | [906cc5f](/rodkot/pdfutil/commit/906cc5f53222c59c3845825d57dd7fdb4c522040) |
| [Ordered batch execution](specs/conversion-and-batch/spec.md#requirement-ordered-batch-execution) | [pipeline.ts](../apps/web/src/tools/batch/pipeline.ts), [BatchDialog.tsx](../apps/web/src/tools/batch/BatchDialog.tsx) | [automation.spec.ts](../apps/web/e2e/automation.spec.ts) | [f78e3d3](/rodkot/pdfutil/commit/f78e3d358942ca87684286e86cf1367d76763359) |

## Scan processing

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Browser text recognition](specs/scan-processing/spec.md#requirement-browser-text-recognition) | [run.ts](../apps/web/src/ocr/run.ts), [ocr.ts](../apps/web/src/ocr/ocr.ts), [ops.ts](../apps/web/src/engine/ops.ts), [ocr-assets.mjs](../apps/web/scripts/ocr-assets.mjs) | [ocr.spec.ts](../apps/web/e2e/ocr.spec.ts), [ocr.test.ts](../apps/web/src/ocr/ocr.test.ts) | [c2b31e8](/rodkot/pdfutil/commit/c2b31e87a08aafe50efb76fd6ec15db7cb755ae6), [4159d08](/rodkot/pdfutil/commit/4159d08d7258357cfae71c22446ba03753fb8dac) |
| [Scan straightening](specs/scan-processing/spec.md#requirement-scan-straightening) | [deskew.ts](../apps/web/src/engine/deskew.ts), [pageops.ts](../apps/web/src/engine/pageops.ts), [specs.ts](../apps/web/src/tools/dialogs/specs.ts) | [deskew.test.ts](../apps/web/src/engine/deskew.test.ts), [deskew.spec.ts](../apps/web/e2e/deskew.spec.ts) | [ae214d4](/rodkot/pdfutil/commit/ae214d43510dade780a8ed8861c7c29f4d39be7c) |
| [Blank page removal](specs/scan-processing/spec.md#requirement-blank-page-removal) | [blank.ts](../apps/web/src/engine/blank.ts), [worker.ts](../apps/web/src/engine/worker.ts), [specs.ts](../apps/web/src/tools/dialogs/specs.ts) | [blank.test.ts](../apps/web/src/engine/blank.test.ts), [blank.spec.ts](../apps/web/e2e/blank.spec.ts) | [b7a216c](/rodkot/pdfutil/commit/b7a216cb2f4e9757efc4396a968f95382ce1c8cf) |

## Local privacy

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Encrypted tab sessions](specs/local-privacy/spec.md#requirement-encrypted-tab-sessions) | [session.ts](../apps/web/src/store/session.ts), [privacy.ts](../apps/web/src/store/privacy.ts), [documents.ts](../apps/web/src/store/documents.ts), [PrivacyDialog.tsx](../apps/web/src/ui/PrivacyDialog.tsx) | [session.test.ts](../apps/web/src/store/session.test.ts), [session.spec.ts](../apps/web/e2e/session.spec.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [906cc5f](/rodkot/pdfutil/commit/906cc5f53222c59c3845825d57dd7fdb4c522040) |
| [Document network controls](specs/local-privacy/spec.md#requirement-document-network-controls) | [privacy.ts](../apps/web/src/store/privacy.ts), [api.ts](../apps/web/src/server/api.ts), [ServerToolDialog.tsx](../apps/web/src/server/ServerToolDialog.tsx), [cms.ts](../apps/web/src/sign/cms.ts), [fontutil.ts](../apps/web/src/inspect/fontutil.ts) | [server-tools.spec.ts](../apps/web/e2e/server-tools.spec.ts), [api.test.ts](../apps/web/src/server/api.test.ts), [fontutil.spec.ts](../apps/web/e2e/fontutil.spec.ts), [pdfa.spec.ts](../apps/web/e2e/pdfa.spec.ts) | [906cc5f](/rodkot/pdfutil/commit/906cc5f53222c59c3845825d57dd7fdb4c522040), [a63ef65](/rodkot/pdfutil/commit/a63ef6533b18be0964ee4307b7905b827fd44ed8) |
| [Offline reading and recognition](specs/local-privacy/spec.md#requirement-offline-reading-and-recognition) | [vite.config.ts](../apps/web/vite.config.ts), [UpdateToast.tsx](../apps/web/src/ui/UpdateToast.tsx), [ocr-assets.mjs](../apps/web/scripts/ocr-assets.mjs), [api.py](../services/pdfutil/api.py) | [offline.spec.ts](../apps/web/e2e/offline.spec.ts), [security.spec.ts](../apps/web/e2e/security.spec.ts) | [59b7ed2](/rodkot/pdfutil/commit/59b7ed26c263ebeb2ee4fa8b6ecbd549b46b1e97) |

## Server tools

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Tool discovery and results](specs/server-tools/spec.md#requirement-tool-discovery-and-results) | [api.py](../services/pdfutil/api.py), [__init__.py](../services/pdfutil/tools/__init__.py), [api.ts](../apps/web/src/server/api.ts) | [test_api.py](../services/tests/test_api.py), [api.test.ts](../apps/web/src/server/api.test.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90) |
| [Bounded transient processing](specs/server-tools/spec.md#requirement-bounded-transient-processing) | [api.py](../services/pdfutil/api.py), [config.py](../services/pdfutil/config.py) | [test_api.py](../services/tests/test_api.py) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [906cc5f](/rodkot/pdfutil/commit/906cc5f53222c59c3845825d57dd7fdb4c522040) |
| [Server transformations](specs/server-tools/spec.md#requirement-server-transformations) | [convert.py](../services/pdfutil/tools/convert.py), [ocr.py](../services/pdfutil/tools/ocr.py), [optimize.py](../services/pdfutil/tools/optimize.py), [security.py](../services/pdfutil/tools/security.py) | [test_tools.py](../services/tests/test_tools.py), [test_api.py](../services/tests/test_api.py), [server-tools.spec.ts](../apps/web/e2e/server-tools.spec.ts) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [f78e3d3](/rodkot/pdfutil/commit/f78e3d358942ca87684286e86cf1367d76763359), [746695b](/rodkot/pdfutil/commit/746695bc6c0303212365f867304d27e7877a4546) |

## Deployment

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Web and API isolation](specs/deployment/spec.md#requirement-web-and-api-isolation) | [docker-compose.yml](../docker-compose.yml), [nginx.conf](../deploy/nginx.conf), [security-headers.conf](../deploy/security-headers.conf), [docker-compose.yml.j2](../deploy/roles/pdfutil/templates/docker-compose.yml.j2) | [security.spec.ts](../apps/web/e2e/security.spec.ts), [main.yml](../deploy/roles/pdfutil/tasks/main.yml) | [10b4638](/rodkot/pdfutil/commit/10b4638071fdea4f9431c699cf63a329fb866d90), [906cc5f](/rodkot/pdfutil/commit/906cc5f53222c59c3845825d57dd7fdb4c522040) |
| [Release deployment and health checks](specs/deployment/spec.md#requirement-release-deployment-and-health-checks) | [pdfutil.yml](../deploy/pdfutil.yml), [web.Dockerfile](../deploy/web.Dockerfile), [main.yml](../deploy/roles/pdfutil/tasks/main.yml), [ansible.cfg](../deploy/ansible.cfg) | [main.yml](../deploy/roles/pdfutil/tasks/main.yml), [README.md](../deploy/README.md) | [5905b02](/rodkot/pdfutil/commit/5905b02ce3a9585220c3de37df41581f2e6acbc8), [dffbf40](/rodkot/pdfutil/commit/dffbf406792a458506cafd142722f584b52ff6c7), [742eaf5](/rodkot/pdfutil/commit/742eaf50f6bb57c74a24d51af9fe988a0880ce3c), [5af6d8f](/rodkot/pdfutil/commit/5af6d8fa1e932ad1d8b98456da113282d0042a79), [3db1316](/rodkot/pdfutil/commit/3db131677a8a020a31825a79727d3abc29f547ba), [afb4ef3](/rodkot/pdfutil/commit/afb4ef3e23e9c99d1e6a20ba979d21f6ffaa646d) |

## Specification workflow

| Requirement | Implementation | Verification | Earlier commits |
| --- | --- | --- | --- |
| [Change lifecycle](specs/specification-workflow/spec.md#requirement-change-lifecycle) | [config.yaml](../openspec/config.yaml), [CONTRIBUTING.md](../CONTRIBUTING.md), [SKILL.md](../.agents/skills/openspec-archive-change/SKILL.md) | [ci.yml](../.github/workflows/ci.yml), [trace.test.mjs](../scripts/openspec/trace.test.mjs) | — |
| [Requirement evidence](specs/specification-workflow/spec.md#requirement-requirement-evidence) | [traceability.md](../openspec/traceability.md), [evidence.mjs](../scripts/openspec/evidence.mjs) | [trace.test.mjs](../scripts/openspec/trace.test.mjs) | — |
| [Commit references](specs/specification-workflow/spec.md#requirement-commit-references) | [commit-msg](../.githooks/commit-msg), [commits.mjs](../scripts/openspec/commits.mjs), [ci.yml](../.github/workflows/ci.yml) | [trace.test.mjs](../scripts/openspec/trace.test.mjs) | — |
