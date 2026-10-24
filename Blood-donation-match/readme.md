Blood Donation Matching System
=============================

Overview
--------

This project implements a blood donation matching system that pairs donors with receivers based on compatibility and proximity. The system consists of several modules:

* `utils.py`: Provides utility functions for calculating distances between locations using the Haversine formula.
* `main.py`: The main entry point of the program, responsible for loading data, creating a matcher instance, and finding matches between donors and receivers.
* `matcher.py`: Defines the `BloodMatcher` class, which encapsulates the logic for finding compatible donors for a given receiver.
* `data_models.py`: Defines data models for donors and receivers, including their attributes and behaviors.
* `compatibility.py`: Defines a dictionary of blood type compatibilities used by the matcher.

Usage
-----

To run the program, execute `python main.py`. The program loads the synthetic `blood_data.example.csv` by default. You can provide another CSV path as the first argument when testing with your own data.

Local `blood_data.csv` files are ignored by Git because donor datasets may contain personal and health information. Do not commit real donor data.

Configuration
-------------

The program uses the following configuration:

* `blood_data.example.csv`: Synthetic input data for a local demonstration.
* `compatibility.py`: The dictionary of blood type compatibilities used by the matcher.

Data Models
------------

The program defines two data models:

* `Donor`: Represents a blood donor with attributes such as name, blood group, location, availability, and health conditions.
* `Receiver`: Represents a blood receiver with attributes such as required blood group, urgency level, location, and preferred distance.

Matcher
-------

The `BloodMatcher` class is responsible for finding compatible donors for a given receiver. It uses the following logic:

* Filters donors based on availability, eligibility, and blood type compatibility.
* Calculates the distance between each donor and the receiver using the Haversine formula.
* Scores each donor based on blood type match, proximity, and other factors.
* Returns the top N matches for the receiver.
