import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gray-50">
      <Card className="w-full max-w-md mx-4">
        <CardContent className="pt-6">
          <div className="flex mb-4 gap-2 items-center">
            <Compass className="h-7 w-7 text-primary" />
            <h1 className="text-2xl font-bold text-gray-900">Page not found</h1>
          </div>
          <p className="mt-2 text-sm text-gray-600">
            Nothing lives at this address. It may have been deleted, or the link is off by a character.
          </p>
          <Button asChild className="mt-5">
            <Link href="/dashboard">Back to the dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

/** In-app version for a record that does not exist, shown inside the layout. */
export function MissingPanel({ title, href, cta }: { title: string; href: string; cta: string }) {
  return (
    <div className="flex-1 flex items-center justify-center p-8" data-testid="missing-panel">
      <div className="max-w-sm text-center">
        <Compass className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          It may have been deleted, or the link is wrong.
        </p>
        <Button asChild className="mt-5">
          <Link href={href}>{cta}</Link>
        </Button>
      </div>
    </div>
  );
}
