import argparse
import csv
from pathlib import Path

from data_models import Donor, Receiver
from matcher import BloodMatcher
from utils import haversine


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "csv_file",
        nargs="?",
        type=Path,
        default=Path(__file__).with_name("blood_data.example.csv"),
        help="CSV file containing donor records (defaults to synthetic example data)",
    )
    csv_file = parser.parse_args().csv_file

    donor_data = []
    with open(csv_file, 'r', newline='', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        for row in reader:
            donor_data.append(row)

    donors = [Donor(d) for d in donor_data]

    receiver_data = {
        'Required Blood Group': 'AB+',
        'Urgency Level': 'Low',
        'Location (Latitude)': 17.3850,
        'Location (Longitude)': 78.4867,
        'Preferred Distance': 5
    }
    receiver = Receiver(receiver_data)

    matcher = BloodMatcher()
    matches = matcher.find_matches(receiver, donors, top_n=5)

    print(f"Top {len(matches)} matches for {receiver.required_blood} request:")
    for score, donor in matches:
        distance_km = haversine(*donor.location, *receiver.location)
        print(f"- {donor.name} => Score: {score:.1f} | Blood: {donor.blood_group} | Distance: {distance_km:.1f} km")
