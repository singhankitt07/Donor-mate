from datetime import datetime, timedelta

class Donor:
    def __init__(self, data):
        normalized_bg = (data['Blood Group']
                         .replace('--', '-')
                         .replace('++', '+')
                         .replace('+-', '+')
                         .replace('-+', '+'))

        self.name = data['Name']
        self.blood_group = normalized_bg
        self.location = (float(data['Location (Latitude)']), float(data['Location (Longitude)']))
        self.availability = (data['Availability'].strip().lower() == 'available')
        self.health_conditions = data['Health Conditions']

        try:
            self.last_donation = datetime.strptime(data['Last Donation Date'], '%d-%b-%y')
        except ValueError:
            self.last_donation = datetime(1900, 1, 1)
        
        self.success_rate = float(data['Historical Matching Success Rate']) if data['Historical Matching Success Rate'] else 0.0
        self.response_time = int(data['Donor Response Time']) if data['Donor Response Time'] else 0
        self.donation_freq = int(data['Donation Frequency']) if data['Donation Frequency'] else 8
        self.total_donations = int(data['Total Donations']) if data['Total Donations'] else 0

    def is_eligible(self):
        min_donation_interval = timedelta(weeks=self.donation_freq)
        healthy = self.health_conditions.strip().lower() == 'healthy'
        enough_time_passed = (datetime.now() - self.last_donation) > min_donation_interval
        return healthy and enough_time_passed

class Receiver:
    def __init__(self, data):
        self.required_blood = data['Required Blood Group']
        self.urgency = data['Urgency Level'].capitalize()
        self.location = (float(data['Location (Latitude)']), float(data['Location (Longitude)']))
        self.preferred_distance = float(data['Preferred Distance'])
