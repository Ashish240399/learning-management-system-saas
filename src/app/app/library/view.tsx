"use client";

import * as React from "react";
import { BookCopy, BookUp, Library, Plus, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { StatCard } from "@/components/shared/stat-card";
import { DataList } from "@/components/shared/data-list";
import { FormDialog } from "@/components/shared/form-dialog";
import { FilterSelect, SearchInput, Toolbar } from "@/components/shared/toolbar";
import { PersonCell } from "@/components/shared/user-avatar";
import { RowActions } from "@/components/workspace/row-actions";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import type { BookLoan, LibraryBook } from "@/core/domain/types";
import { formatDate, todayISO } from "@/lib/utils";

export default function LibraryPage() {
  const services = useServices();
  const { user } = useSession();
  const { data: scope } = useScope();
  const { data } = useLiveQuery(async (s) => ({ books: await s.library.list({ orderBy: { field: "title" } }), loans: await s.library.loans.list({ orderBy: { field: "issuedAt", direction: "desc" } }) }));
  const { run } = useAction();
  const [tab, setTab] = React.useState("catalogue");
  const [q, setQ] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [bookDialog, setBookDialog] = React.useState<{ open: boolean; value?: LibraryBook }>({ open: false });
  const [issuing, setIssuing] = React.useState<LibraryBook | null>(null);
  const isStaff = user.role === "admin" || user.role === "teacher";

  if (!scope || !data) return <PageSkeleton />;
  const { books, loans } = data;
  const bookTitle = (id: string) => books.find((b) => b.id === id)?.title ?? "—";
  const categories = [...new Set(books.map((b) => b.category))].sort();
  const active = loans.filter((l) => !l.returnedAt);
  const overdue = active.filter((l) => l.dueAt < todayISO());
  const myIds = new Set([user.id, ...scope.myStudents.map((s) => s.id)]);
  const visibleLoans = isStaff ? loans : loans.filter((l) => myIds.has(l.borrowerId));
  const filteredBooks = books.filter((b) => (category === "all" || b.category === category) && `${b.title} ${b.author} ${b.isbn}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader title="Library" description="Catalogue, circulation and overdue tracking." actions={isStaff && <Button onClick={() => setBookDialog({ open: true })}><Plus /> Add book</Button>} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Titles" value={books.length} icon={Library} />
        <StatCard label="Copies" value={books.reduce((s, b) => s + b.totalCopies, 0)} icon={BookCopy} tone="text-sky-600 bg-sky-500/10" />
        <StatCard label="On loan" value={active.length} icon={BookUp} tone="text-amber-600 bg-amber-500/10" />
        <StatCard label="Overdue" value={overdue.length} tone="text-destructive bg-destructive/10" />
      </div>
      <Tabs value={tab} onValueChange={setTab} className="mb-4">
        <TabsList>
          <TabsTrigger value="catalogue">Catalogue</TabsTrigger>
          <TabsTrigger value="loans">{isStaff ? "Circulation" : "My loans"}</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "catalogue" ? (
        <>
          <Toolbar>
            <SearchInput value={q} onChange={setQ} placeholder="Search title, author, ISBN…" />
            <FilterSelect value={category} onChange={setCategory} options={[{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))]} />
          </Toolbar>
          <DataList<LibraryBook>
            rows={filteredBooks}
            apiPage={!q.trim() ? { collection: "books", query: { where: category === "all" ? undefined : { category }, orderBy: { field: "title", direction: "asc" } } } : undefined}
            getKey={(b) => b.id}
            empty={<EmptyState icon={Library} title="No books found" />}
            columns={[
              { key: "title", header: "Title", primary: true, cell: (b) => <div><p className="font-medium whitespace-normal">{b.title}</p><p className="text-muted-foreground text-xs">{b.author}</p></div> },
              { key: "cat", header: "Category", cell: (b) => <Badge variant="secondary">{b.category}</Badge> },
              { key: "isbn", header: "ISBN", cell: (b) => b.isbn ?? "—", hideOnMobile: true },
              { key: "avail", header: "Available", cell: (b) => <Badge variant={b.availableCopies ? "success" : "destructive"}>{b.availableCopies}/{b.totalCopies}</Badge> },
            ]}
            actions={isStaff ? (b) => (
              <RowActions onEdit={() => setBookDialog({ open: true, value: b })} onDelete={() => run(() => services.library.remove(b.id), "Book removed")} deleteLabel={b.title}
                extra={b.availableCopies ? [{ label: "Issue book", icon: BookUp, onClick: () => setIssuing(b) }] : []} />
            ) : undefined}
          />
        </>
      ) : (
        <DataList<BookLoan>
          rows={visibleLoans}
          apiPage={{ collection: "loans", query: { orderBy: { field: "issuedAt", direction: "desc" } } }}
          getKey={(l) => l.id}
          empty={<EmptyState icon={BookUp} title="No loans" />}
          columns={[
            { key: "book", header: "Book", primary: true, cell: (l) => <span className="font-medium whitespace-normal">{bookTitle(l.bookId)}</span> },
            { key: "who", header: "Borrower", cell: (l) => <PersonCell name={scope.personName(l.borrowerId)} /> },
            { key: "issued", header: "Issued", cell: (l) => formatDate(l.issuedAt) },
            { key: "due", header: "Due", cell: (l) => formatDate(l.dueAt) },
            { key: "status", header: "Status", cell: (l) => l.returnedAt ? <Badge variant="secondary">Returned {formatDate(l.returnedAt, { day: "numeric", month: "short" })}</Badge> : l.dueAt < todayISO() ? <Badge variant="destructive">Overdue</Badge> : <Badge variant="warning">On loan</Badge> },
          ]}
          actions={isStaff ? (l) => !l.returnedAt && <Button size="sm" variant="outline" onClick={() => run(() => services.library.returnLoan(l.id), "Book returned")}><Undo2 /> Return</Button> : undefined}
        />
      )}
      <FormDialog
        open={bookDialog.open}
        onOpenChange={(o) => setBookDialog((d) => ({ ...d, open: o }))}
        title={bookDialog.value ? "Edit book" : "Add book"}
        initial={bookDialog.value ?? { totalCopies: 1, category: "Fiction" }}
        fields={[
          { name: "title", label: "Title", required: true, full: true },
          { name: "author", label: "Author", required: true },
          { name: "category", label: "Category", required: true },
          { name: "isbn", label: "ISBN" },
          { name: "totalCopies", label: "Copies", type: "number", required: true, min: 1 },
        ]}
        onSubmit={async (v) => {
          const b = bookDialog.value;
          const res = await run(() => {
            if (!b) return services.library.addBook(v as LibraryBook);
            const onLoan = b.totalCopies - b.availableCopies;
            if (v.totalCopies < onLoan) throw new Error(`${onLoan} copies are currently on loan`);
            return services.library.update(b.id, { ...v, availableCopies: v.totalCopies - onLoan });
          }, "Book saved");
          return res !== undefined;
        }}
      />
      {issuing && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setIssuing(null)}
          title={`Issue “${issuing.title}”`}
          initial={{ days: 14 }}
          submitLabel="Issue"
          fields={[
            { name: "borrowerId", label: "Borrower", type: "select", required: true, full: true, options: [...scope.students, ...scope.staff].map((p) => ({ value: p.id, label: `${p.name}${p.classId ? ` · ${scope.classLabel(p.classId)}` : ""}` })) },
            { name: "days", label: "Loan period (days)", type: "number", required: true },
          ]}
          onSubmit={async (v) => (await run(() => services.library.issue(issuing.id, v.borrowerId, v.days), "Book issued")) !== undefined}
        />
      )}
    </>
  );
}
