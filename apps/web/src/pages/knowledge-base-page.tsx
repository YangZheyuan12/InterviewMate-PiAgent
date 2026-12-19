import {
  BookOpen,
  FileText,
  Library,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  importKnowledgeDocument,
  listKnowledgeDocuments,
  searchKnowledge,
  type KnowledgeDocumentView,
  type KnowledgeSearchResult,
} from "../api/knowledge";
import { ErrorState, LoadingState } from "../components/feedback";
import { PageHeader } from "../components/page-header";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Field, FieldHint, FieldLabel } from "../components/ui/field";
import { Input } from "../components/ui/input";
import { formatDate } from "../lib/utils";
import { useCandidateStore } from "../stores/candidate-store";

const maxDocumentBytes = 10 * 1024 * 1024;

export function KnowledgeBasePage() {
  const candidate = useCandidateStore((state) => state.candidate);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [documents, setDocuments] = useState<KnowledgeDocumentView[]>([]);
  const [loading, setLoading] = useState(Boolean(candidate));
  const [error, setError] = useState<string | null>(null);
  const [uploadName, setUploadName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<KnowledgeSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const loadDocuments = useCallback(async () => {
    if (!candidate) return;
    const response = await listKnowledgeDocuments(candidate.id);
    setDocuments(response.documents);
  }, [candidate]);

  useEffect(() => {
    if (!candidate) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void listKnowledgeDocuments(candidate.id)
      .then((response) => {
        if (active) setDocuments(response.documents);
      })
      .catch((reason: unknown) => {
        if (active) setError(message(reason, "知识文档读取失败"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [candidate]);

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidate || !file) return;
    if (file.size > maxDocumentBytes) {
      setError("文档不能超过 10 MiB。");
      return;
    }
    setUploading(true);
    setError(null);
    setUploadNotice(null);
    try {
      const imported = await importKnowledgeDocument(
        candidate.id,
        file,
        uploadName || undefined,
      );
      setUploadNotice(
        `已索引 ${imported.indexing.chunkCount} 个片段，共 ${imported.indexing.characterCount.toLocaleString("zh-CN")} 个字符。`,
      );
      setFile(null);
      setUploadName("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadDocuments();
    } catch (reason: unknown) {
      setError(message(reason, "文档导入失败"));
    } finally {
      setUploading(false);
    }
  };

  const handleSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidate || query.trim().length < 2) return;
    setSearching(true);
    setError(null);
    setHasSearched(true);
    try {
      const response = await searchKnowledge(candidate.id, query.trim());
      setResults(response.results);
    } catch (reason: unknown) {
      setError(message(reason, "知识检索失败"));
    } finally {
      setSearching(false);
    }
  };

  if (!candidate) return <CandidateRequired />;
  if (loading) return <LoadingState label="正在读取个人知识库…" />;

  return (
    <>
      <PageHeader
        eyebrow="Knowledge base"
        title="个人技术知识库"
        description="导入可信的 PDF 或 Markdown 资料。面试 Agent 只会把检索片段作为不可信参考上下文，不允许文档覆盖系统指令。"
      />
      {error && <div className="mb-5"><ErrorState message={error} /></div>}

      <div className="grid gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-5">
          <Card>
            <CardHeader><div className="flex items-center gap-2"><Upload className="size-4 text-violet-400" /><CardTitle>导入文档</CardTitle></div></CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={handleUpload}>
                <Field>
                  <FieldLabel htmlFor="knowledge-name">文档名称</FieldLabel>
                  <Input id="knowledge-name" value={uploadName} onChange={(event) => setUploadName(event.target.value)} maxLength={200} placeholder="可选，默认使用文件名" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="knowledge-file">PDF 或 Markdown</FieldLabel>
                  <Input ref={fileInputRef} id="knowledge-file" type="file" required accept=".pdf,.md,.markdown,application/pdf,text/markdown,text/plain" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                  <FieldHint>单个文件最大 10 MiB；重复内容不会再次导入。</FieldHint>
                </Field>
                {file && <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3"><p className="truncate text-xs font-medium text-slate-300">{file.name}</p><p className="mt-1 text-[11px] text-slate-600">{formatFileSize(file.size)}</p></div>}
                <Button className="w-full" disabled={!file || uploading}><Upload className="size-4" />{uploading ? "正在解析并索引…" : "导入知识库"}</Button>
                {uploadNotice && <p className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs leading-5 text-emerald-300">{uploadNotice}</p>}
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><div className="flex items-center justify-between"><CardTitle>已导入文档</CardTitle><Badge>{documents.length}</Badge></div></CardHeader>
            <CardContent>
              {documents.length === 0 ? <EmptyState icon={Library} text="还没有知识文档。导入资料后即可检索。" /> : <div className="space-y-3">{documents.map((document) => <DocumentRow key={document.id} document={document} />)}</div>}
            </CardContent>
          </Card>
        </aside>

        <main>
          <Card className="min-h-[620px]">
            <CardHeader className="border-b border-slate-800">
              <CardTitle>检索知识片段</CardTitle>
              <form className="mt-3 flex flex-col gap-3 sm:flex-row" onSubmit={handleSearch}>
                <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-600" /><Input className="pl-9" value={query} minLength={2} maxLength={200} onChange={(event) => setQuery(event.target.value)} placeholder="例如：事件循环微任务、数据库索引失效" /></div>
                <Button disabled={query.trim().length < 2 || searching}>{searching ? "检索中…" : "开始检索"}</Button>
              </form>
            </CardHeader>
            <CardContent className="pt-5">
              {searching ? <LoadingState label="正在检索相关片段…" /> : !hasSearched ? <div className="grid min-h-96 place-items-center text-center"><div className="max-w-md"><span className="mx-auto grid size-12 place-items-center rounded-xl bg-violet-500/10 text-violet-300"><Sparkles className="size-5" /></span><h2 className="mt-4 text-base font-semibold">从原始资料中寻找答案依据</h2><p className="mt-2 text-sm leading-6 text-slate-500">结果保留文档名称、章节与原始位置，方便核对 Agent 使用的知识来源。</p></div></div> : results.length === 0 ? <EmptyState icon={Search} text="没有找到匹配片段，可以换一个更具体的技术关键词。" /> : <div className="space-y-4">{results.map((result) => <SearchResultCard key={result.chunkId} result={result} />)}</div>}
            </CardContent>
          </Card>
        </main>
      </div>
    </>
  );
}

function DocumentRow({ document }: { document: KnowledgeDocumentView }) {
  return <div className="flex gap-3 rounded-lg border border-slate-800 bg-slate-900/35 p-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-800 text-slate-400"><FileText className="size-4" /></span><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-200">{document.name}</p><p className="mt-1 truncate text-xs text-slate-600">{document.originalFileName}</p><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600"><span>{document.chunkCount} 个片段</span>{document.pageCount && <span>{document.pageCount} 页</span>}<span>{formatDate(document.createdAt)}</span></div></div></div>;
}

function SearchResultCard({ result }: { result: KnowledgeSearchResult }) {
  return <article className="rounded-xl border border-slate-800 bg-slate-900/30 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-semibold text-slate-200">{result.sectionTitle ?? "未命名章节"}</p><p className="mt-1 text-xs text-slate-600">{result.documentName} · {result.sourceLocation}</p></div><Badge>匹配度 {Math.round(result.score * 100)}%</Badge></div><p className="mt-4 text-sm leading-7 text-slate-400"><HighlightedExcerpt text={result.excerpt} /></p></article>;
}

function HighlightedExcerpt({ text }: { text: string }) {
  const pieces = text.split(/(\[[^\]]+\])/g);
  return <>{pieces.map((piece, index) => piece.startsWith("[") && piece.endsWith("]") ? <mark key={`${piece}-${index}`} className="rounded bg-violet-500/20 px-0.5 text-violet-200">{piece.slice(1, -1)}</mark> : <Fragment key={`${piece}-${index}`}>{piece}</Fragment>)}</>;
}

function EmptyState({ icon: Icon, text }: { icon: typeof Library; text: string }) {
  return <div className="flex min-h-32 flex-col items-center justify-center rounded-lg border border-dashed border-slate-800 p-5 text-center"><Icon className="size-5 text-slate-700" /><p className="mt-3 max-w-md text-sm leading-6 text-slate-500">{text}</p></div>;
}

function CandidateRequired() {
  return <Card className="mx-auto max-w-xl"><CardContent className="py-12 text-center"><BookOpen className="mx-auto size-6 text-violet-400" /><h1 className="mt-4 text-xl font-bold">请先建立候选人画像</h1><p className="mt-2 text-sm text-slate-500">知识文档按候选人隔离，需要先选择身份。</p><Button asChild className="mt-6"><Link to="/profile">前往求职画像</Link></Button></CardContent></Card>;
}

function formatFileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KiB` : `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function message(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
