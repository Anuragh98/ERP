"""
Management command to generate 30 days of realistic retail invoices for Analytics & GST testing.
Usage: python manage.py seed_monthly_demo [--days 30] [--reset]
"""
from django.core.management.base import BaseCommand

from reports.demo_seed import seed_monthly_demo_data


class Command(BaseCommand):
    help = "Seed 30 days of realistic POS invoices across departments for analytics and reports."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=30, help="Number of days back to populate")
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Delete existing DEMO-M1-* invoices before recreating",
        )

    def handle(self, *args, **options):
        result = seed_monthly_demo_data(days=options["days"], reset=options["reset"])
        self.stdout.write(
            self.style.SUCCESS(
                f"30-day demo seed complete: created={result['created_count']}, "
                f"skipped={result['skipped_count']}, total_demo={result['total_demo_invoices']}."
            )
        )
