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
